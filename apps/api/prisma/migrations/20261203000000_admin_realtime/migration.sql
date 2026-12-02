BEGIN;
-- Durable notifications and committed change signals. No existing booking data is rewritten.
CREATE TABLE "AdminEvent" (
    "id" BIGSERIAL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "bookingCode" TEXT,
    "roomNumber" TEXT,
    "audience" TEXT[] NOT NULL,
    "notification" BOOLEAN NOT NULL DEFAULT false,
    "dedupKey" TEXT UNIQUE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AdminEvent_notification_id_idx" ON "AdminEvent"("notification", "id");
CREATE INDEX "AdminEvent_createdAt_idx" ON "AdminEvent"("createdAt");
CREATE TABLE "AdminEventRead" (
    "eventId" BIGINT NOT NULL REFERENCES "AdminEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("eventId", "userId")
);
CREATE INDEX "AdminEventRead_userId_idx" ON "AdminEventRead"("userId");

CREATE FUNCTION dgh_emit_admin_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('dgh_admin_event', NEW.id::text);
    RETURN NEW;
END;
$$;
CREATE TRIGGER dgh_event_signal AFTER INSERT ON "AdminEvent" FOR EACH ROW EXECUTE FUNCTION dgh_emit_admin_event();

CREATE FUNCTION dgh_capture_admin_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_row jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
    new_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
    row_data jsonb := CASE WHEN TG_OP = 'DELETE' THEN old_row ELSE new_row END;
    event_kind text := 'DATA_CHANGED';
    event_scope text;
    booking_code text;
    room_number text;
    visible boolean := false;
    staff text[] := ARRAY['ADMIN','MANAGER','RECEPTIONIST'];
    all_staff text[] := ARRAY['ADMIN','MANAGER','RECEPTIONIST','HOUSEKEEPING'];
    managers text[] := ARRAY['ADMIN','MANAGER'];
    audience text[] := staff;
BEGIN
    -- Ignore email-only worker writes and no-op timestamps.
    IF TG_OP = 'UPDATE' AND (old_row - ARRAY['updatedAt','confirmationEmailState','confirmationEmailClaimedAt','refundEmailState','refundEmailClaimedAt']) =
        (new_row - ARRAY['updatedAt','confirmationEmailState','confirmationEmailClaimedAt','refundEmailState','refundEmailClaimedAt']) THEN RETURN NEW; END IF;
    CASE TG_TABLE_NAME
        WHEN 'Booking' THEN
            event_scope := 'booking'; booking_code := row_data->>'code';
            SELECT number INTO room_number FROM "PhysicalRoom" WHERE id = row_data->>'roomId';
            IF TG_OP <> 'DELETE' THEN
                IF new_row->>'status' IS DISTINCT FROM old_row->>'status' THEN
                    event_kind := CASE new_row->>'status' WHEN 'CONFIRMED' THEN 'BOOKING_CONFIRMED' WHEN 'CANCELLED' THEN 'BOOKING_CANCELLED' WHEN 'CHECKED_IN' THEN 'CHECK_IN' WHEN 'CHECKED_OUT' THEN 'CHECK_OUT' WHEN 'NO_SHOW' THEN 'NO_SHOW' ELSE 'DATA_CHANGED' END;
                ELSIF new_row->>'checkOut' IS DISTINCT FROM old_row->>'checkOut' THEN event_kind := 'EXTEND_STAY';
                ELSIF new_row->>'roomId' IS DISTINCT FROM old_row->>'roomId' THEN event_kind := 'ROOM_TRANSFER';
                ELSIF new_row->>'expectedArrivalAt' IS DISTINCT FROM old_row->>'expectedArrivalAt' OR new_row->>'lateArrivalNote' IS DISTINCT FROM old_row->>'lateArrivalNote' THEN event_kind := 'ARRIVAL_UPDATED'; END IF;
                visible := event_kind <> 'DATA_CHANGED';
            END IF;
            IF event_kind IN ('BOOKING_CANCELLED', 'NO_SHOW') AND (SELECT coalesce(sum(CASE WHEN kind = 'PAYMENT' THEN "amountVnd" ELSE -"amountVnd" END),0) FROM "PaymentTransaction" WHERE "bookingId" = row_data->>'id') > coalesce((row_data->>'cancelFeeVnd')::int,0) THEN
                INSERT INTO "AdminEvent" (kind, scope, "bookingCode", audience, notification) VALUES ('REFUND_REQUIRED', 'payment', booking_code, managers, true);
            END IF;
            -- Housekeeping receives an anonymous KPI invalidation, never guest/payment data.
            IF new_row->>'status' IS DISTINCT FROM old_row->>'status' THEN
                INSERT INTO "AdminEvent" (kind, scope, audience) VALUES ('DATA_CHANGED', 'booking', ARRAY['HOUSEKEEPING']);
            END IF;
        WHEN 'PhysicalRoom' THEN
            event_scope := 'room'; audience := all_staff; room_number := row_data->>'number';
            IF TG_OP = 'UPDATE' AND new_row->>'cleaningStatus' IS DISTINCT FROM old_row->>'cleaningStatus' THEN
                event_kind := 'ROOM_' || (new_row->>'cleaningStatus'); visible := true;
            END IF;
        WHEN 'MaintenanceBlock' THEN
            event_scope := 'room'; audience := all_staff; event_kind := 'MAINTENANCE_CHANGED'; visible := true;
            SELECT number INTO room_number FROM "PhysicalRoom" WHERE id = row_data->>'roomId';
        WHEN 'PaymentTransaction' THEN
            event_scope := 'payment';
            SELECT code INTO booking_code FROM "Booking" WHERE id = row_data->>'bookingId';
            IF TG_OP = 'INSERT' THEN
                IF row_data->>'kind' = 'REFUND' THEN
                    -- Reception may refresh folio, but refund notification belongs to managers.
                    INSERT INTO "AdminEvent" (kind, scope, "bookingCode", audience, notification) VALUES ('REFUND_COMPLETED', 'payment', booking_code, managers, true);
                ELSE event_kind := 'PAYMENT_RECORDED'; visible := true; END IF;
            END IF;
        WHEN 'PaymentOrder' THEN
            event_scope := 'payment';
            SELECT code INTO booking_code FROM "Booking" WHERE id = row_data->>'bookingId';
            IF TG_OP <> 'DELETE' AND new_row->>'status' = 'REVIEW_REQUIRED' AND new_row->>'status' IS DISTINCT FROM old_row->>'status' THEN
                INSERT INTO "AdminEvent" (kind, scope, "bookingCode", audience, notification) VALUES ('PAYMENT_REVIEW', 'payment', booking_code, managers, true);
            END IF;
        WHEN 'OnlineRefundRequest' THEN
            event_scope := 'payment'; audience := managers;
            SELECT b.code INTO booking_code FROM "PaymentOrder" p JOIN "Booking" b ON b.id = p."bookingId" WHERE p.id = row_data->>'paymentOrderId';
            IF TG_OP <> 'DELETE' AND new_row->>'status' = 'REVIEW_REQUIRED' AND new_row->>'status' IS DISTINCT FROM old_row->>'status' THEN event_kind := 'REFUND_REVIEW'; visible := true; END IF;
        WHEN 'FolioAdjustment' THEN
            event_scope := 'payment'; SELECT code INTO booking_code FROM "Booking" WHERE id = row_data->>'bookingId';
        WHEN 'ServiceOrder' THEN
            event_scope := 'service'; SELECT code INTO booking_code FROM "Booking" WHERE id = row_data->>'bookingId';
        WHEN 'RoomType' THEN event_scope := 'catalog';
        WHEN 'DailyRate' THEN event_scope := 'catalog';
        WHEN 'SpecialRatePeriod' THEN event_scope := 'catalog';
        WHEN 'RatePlanPolicy' THEN event_scope := 'catalog';
        WHEN 'ExtraService' THEN event_scope := 'catalog';
        WHEN 'Promotion' THEN event_scope := 'catalog';
        WHEN 'HotelSettings' THEN event_scope := 'catalog';
        WHEN 'ContactInquiry' THEN event_scope := 'hotel'; audience := managers;
        WHEN 'Review' THEN event_scope := 'guest';
        WHEN 'Guest' THEN event_scope := 'guest';
        ELSE RETURN NULL;
    END CASE;
    INSERT INTO "AdminEvent" (kind, scope, "bookingCode", "roomNumber", audience, notification)
    VALUES (event_kind, event_scope, booking_code, room_number, audience, visible);
    RETURN NULL;
END;
$$;
DO $$ DECLARE table_name text; BEGIN
    FOREACH table_name IN ARRAY ARRAY['Booking','PhysicalRoom','MaintenanceBlock','PaymentTransaction','PaymentOrder','OnlineRefundRequest','FolioAdjustment','ServiceOrder','RoomType','DailyRate','SpecialRatePeriod','RatePlanPolicy','ExtraService','Promotion','HotelSettings','ContactInquiry','Review','Guest'] LOOP
        EXECUTE format('CREATE TRIGGER dgh_admin_change AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION dgh_capture_admin_change()', table_name);
    END LOOP;
END $$;
CREATE FUNCTION dgh_staff_session_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN PERFORM pg_notify('dgh_staff_session', OLD.id); RETURN OLD; END IF;
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW."isActive" IS DISTINCT FROM OLD."isActive" OR NEW."staffSessionVersion" IS DISTINCT FROM OLD."staffSessionVersion" OR NEW."passwordHash" IS DISTINCT FROM OLD."passwordHash" OR NEW."pendingActivation" IS DISTINCT FROM OLD."pendingActivation" THEN
        PERFORM pg_notify('dgh_staff_session', NEW.id);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER dgh_staff_session AFTER UPDATE OR DELETE ON "User" FOR EACH ROW EXECUTE FUNCTION dgh_staff_session_change();

COMMIT;

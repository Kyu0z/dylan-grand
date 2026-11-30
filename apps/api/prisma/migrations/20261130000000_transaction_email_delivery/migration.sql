ALTER TABLE "Booking" ADD COLUMN "confirmationEmailClaimedAt" TIMESTAMP(3);
ALTER TABLE "PaymentTransaction" ADD COLUMN "refundEmailState" VARCHAR(24), ADD COLUMN "refundEmailClaimedAt" TIMESTAMP(3);
CREATE INDEX "Booking_confirmationEmailState_status_idx" ON "Booking"("confirmationEmailState", "status");
CREATE INDEX "PaymentTransaction_refundEmailState_kind_idx" ON "PaymentTransaction"("refundEmailState", "kind");
-- Existing rows are intentionally not queued for retroactive delivery.

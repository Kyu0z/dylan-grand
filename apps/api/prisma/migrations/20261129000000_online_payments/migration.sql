BEGIN;
ALTER TYPE "PaymentMethod" ADD VALUE 'VNPAY';
ALTER TYPE "PaymentMethod" ADD VALUE 'MOCK';
ALTER TABLE "Booking" ADD COLUMN "paymentPolicySnapshot" JSONB,
 ADD COLUMN "termsAcceptedAt" TIMESTAMP(3), ADD COLUMN "noShowDeadlineAt" TIMESTAMP(3),
 ADD COLUMN "lateArrivalNote" VARCHAR(300), ADD COLUMN "confirmationEmailState" VARCHAR(24);
CREATE TABLE "PaymentOrder" (
 "id" TEXT NOT NULL PRIMARY KEY, "bookingId" TEXT NOT NULL UNIQUE REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "provider" VARCHAR(20) NOT NULL, "environment" VARCHAR(20) NOT NULL, "merchant" VARCHAR(100) NOT NULL,
 "channel" VARCHAR(20) NOT NULL, "amountVnd" INTEGER NOT NULL CHECK ("amountVnd" > 0),
 "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING', "transactionRef" VARCHAR(100),
 "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE ("provider", "environment", "merchant", "transactionRef")
);
CREATE INDEX "PaymentOrder_status_expiresAt_idx" ON "PaymentOrder"("status", "expiresAt");
-- New policy applies prospectively. Existing booking snapshots remain unchanged.
UPDATE "RatePlanPolicy" SET "discountPercent"=0, "freeCancellationHours"=48, "lateFee"='FIRST_NIGHT', "noShowFee"='FIRST_NIGHT' WHERE "code"='FLEXIBLE';
UPDATE "RatePlanPolicy" SET "discountPercent"=10, "freeCancellationHours"=NULL, "lateFee"='FULL', "noShowFee"='FULL' WHERE "code"='NON_REFUNDABLE';
CREATE TABLE "OnlineRefundRequest" (
 "id" TEXT NOT NULL PRIMARY KEY, "paymentOrderId" TEXT NOT NULL REFERENCES "PaymentOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "idempotencyKey" VARCHAR(100) NOT NULL UNIQUE, "amountVnd" INTEGER NOT NULL CHECK ("amountVnd" > 0), "status" VARCHAR(24) NOT NULL,
 "actorId" VARCHAR(50) NOT NULL, "providerRef" VARCHAR(100), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "OnlineRefundRequest_paymentOrderId_status_idx" ON "OnlineRefundRequest"("paymentOrderId", "status");
COMMIT;

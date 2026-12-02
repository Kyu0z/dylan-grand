import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { BookingService } from './booking.service';
import { deliverEmail, gmailConfig, transactionEmailsEnabled, transactionRecipientAllowed } from './email-delivery';
import { bookingEmail, refundEmail } from './transaction-email';

@Injectable()
export class BookingMaintenanceService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private readonly logger = new Logger(BookingMaintenanceService.name);
  constructor(private readonly bookings: BookingService, private readonly db: PrismaService) { }
  onModuleInit() {
    if (process.env.BOOKING_MAINTENANCE_ENABLED === 'false') return;
    this.timer = setInterval(() => void this.run(), 60_000);
    this.timer.unref();
    void this.run();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  private async run() {
    if (this.running) return;
    this.running = true;
    try {
      await this.bookings.expirePendingHolds();
      // No-show is manual; this only records an eligible-arrival notification.
      await this.bookings.notifyEligibleNoShows().catch(() => this.logger.warn('Unable to record arrival notifications; will retry.'));
      if (transactionEmailsEnabled()) {
        // A crash after submitting an email is ambiguous. Do not resend blindly.
        const cutoff = new Date(Date.now() - 10 * 60_000);
        await this.db.booking.updateMany({ where: { confirmationEmailState: 'PROCESSING', OR: [{ confirmationEmailClaimedAt: null }, { confirmationEmailClaimedAt: { lt: cutoff } }] }, data: { confirmationEmailState: 'REVIEW_REQUIRED' } });
        await this.db.paymentTransaction.updateMany({ where: { kind: 'REFUND', refundEmailState: 'PROCESSING', OR: [{ refundEmailClaimedAt: null }, { refundEmailClaimedAt: { lt: cutoff } }] }, data: { refundEmailState: 'REVIEW_REQUIRED' } });
        await this.sendConfirmations();
        await this.sendRefunds();
      }
    } catch { this.logger.error('Booking maintenance failed; will retry next cycle.'); }
    finally { this.running = false; }
  }
  private async sendConfirmations() {
    const rows = await this.db.booking.findMany({ where: { confirmationEmailState: 'PENDING' }, select: { id: true }, orderBy: { createdAt: 'asc' }, take: 20 });
    for (const row of rows) {
      const claim = await this.db.booking.updateMany({ where: { id: row.id, confirmationEmailState: 'PENDING' }, data: { confirmationEmailState: 'PROCESSING', confirmationEmailClaimedAt: new Date() } });
      if (!claim.count) continue;
      let result = 'REVIEW_REQUIRED';
      try {
        const b = await this.db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { guest: true, paymentOrder: true, roomType: true, payments: true, adjustments: true, services: { include: { service: true } } } });
        if (b.status !== 'CONFIRMED' || (b.paymentOrder && b.paymentOrder.status !== 'SUCCEEDED') || !transactionRecipientAllowed(b.guest.email)) result = 'SKIPPED';
        else result = await deliverEmail(gmailConfig(), b.guest.email, bookingEmail(b)) ? 'SENT' : 'REVIEW_REQUIRED';
      } catch { this.logger.warn(`Booking confirmation email needs review: ${row.id}`); }
      await this.db.booking.updateMany({ where: { id: row.id, confirmationEmailState: 'PROCESSING' }, data: { confirmationEmailState: result, confirmationEmailClaimedAt: null } });
    }
  }
  private async sendRefunds() {
    const rows = await this.db.paymentTransaction.findMany({ where: { kind: 'REFUND', refundEmailState: 'PENDING' }, select: { id: true }, orderBy: { createdAt: 'asc' }, take: 20 });
    for (const row of rows) {
      const claim = await this.db.paymentTransaction.updateMany({ where: { id: row.id, kind: 'REFUND', refundEmailState: 'PENDING' }, data: { refundEmailState: 'PROCESSING', refundEmailClaimedAt: new Date() } });
      if (!claim.count) continue;
      let result = 'REVIEW_REQUIRED';
      try {
        const refund = await this.db.paymentTransaction.findUniqueOrThrow({ where: { id: row.id }, include: { booking: { include: { guest: true, paymentOrder: true, payments: true } } } });
        const b = refund.booking;
        if (!transactionRecipientAllowed(b.guest.email)) result = 'SKIPPED';
        else result = await deliverEmail(gmailConfig(), b.guest.email, refundEmail(b, refund)) ? 'SENT' : 'REVIEW_REQUIRED';
      } catch { this.logger.warn(`Refund email needs review: ${row.id}`); }
      await this.db.paymentTransaction.updateMany({ where: { id: row.id, refundEmailState: 'PROCESSING' }, data: { refundEmailState: result, refundEmailClaimedAt: null } });
    }
  }
}

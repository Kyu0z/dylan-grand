import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { snapshot } from './payment-policy';
import { sendBookingConfirmationEmail } from './password-reset';
import { bookingLookupToken } from './util';
import { BookingService } from './booking.service';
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
    try { await this.bookings.expirePendingHolds(); await this.bookings.processNoShows(); await this.sendConfirmations(); }
    catch { this.logger.error('Booking maintenance failed; will retry next cycle.'); }
    finally { this.running = false; }
  }
  private async sendConfirmations() {
    const recipient = process.env.PAYMENT_TEST_EMAIL_RECIPIENT?.trim().toLowerCase();
    if (!recipient) return;
    const rows = await this.db.booking.findMany({ where: { confirmationEmailState: 'PENDING', status: 'CONFIRMED' }, include: { guest: true, paymentOrder: true }, take: 20 });
    for (const b of rows) {
      const state = await this.db.booking.updateMany({ where: { id: b.id, confirmationEmailState: 'PENDING', status: 'CONFIRMED' }, data: { confirmationEmailState: 'PROCESSING' } });
      if (!state.count) continue;
      if (b.guest.email.toLowerCase() !== recipient || !b.paymentOrder) {
        await this.db.booking.update({ where: { id: b.id }, data: { confirmationEmailState: 'SKIPPED' } }); continue;
      }
      const vi = snapshot(b.paymentPolicySnapshot)?.locale === 'vi';
      const key = bookingLookupToken(b.code, b.clientRequestId);
      const text = vi ? `Đặt phòng thử nghiệm ${b.code} đã xác nhận.\nĐã trả: ${b.paymentOrder.amountVnd} VND. Còn lại khi nhận phòng: ${b.totalVnd - b.paymentOrder.amountVnd} VND.\nMã tra cứu riêng: ${key}. Không chia sẻ mã.\nXem điều kiện trong Chính sách đặt phòng.` : `Test reservation ${b.code} confirmed.\nPaid: ${b.paymentOrder.amountVnd} VND. Due at check-in: ${b.totalVnd - b.paymentOrder.amountVnd} VND.\nPrivate lookup key: ${key}. Do not share it.\nSee the Booking Policy for your conditions.`;
      let result = 'SENT';
      try { await sendBookingConfirmationEmail(b.guest.email, vi ? '[TEST] Xác nhận đặt phòng Dylan Grand' : '[TEST] Dylan Grand reservation confirmation', text); }
      catch { result = 'REVIEW_REQUIRED'; }
      await this.db.booking.update({ where: { id: b.id }, data: { confirmationEmailState: result } });
    }
  }
}

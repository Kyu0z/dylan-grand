import { Global, Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { HotelService } from './hotel.service';
import { BookingService } from './booking.service';
import { FinanceService } from './finance.service';
import { OnlinePaymentService } from './online-payment.service';
import { BookingMaintenanceService } from './booking-maintenance.service';
import { ReportService } from './report.service';

@Global()
@Module({
  providers: [BookingMaintenanceService, AuthService, HotelService, BookingService, FinanceService, ReportService, OnlinePaymentService],
  exports: [AuthService, HotelService, BookingService, FinanceService, ReportService, OnlinePaymentService],
})
export class CoreModule { }

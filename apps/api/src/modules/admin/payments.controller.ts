import { readPagination } from '../../core/pagination';
import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.guard';
import { OnlinePaymentService } from '../../core/online-payment.service';
import { IsInt, IsString, Min, Max, Length } from 'class-validator';
import { FinanceService } from '../../core/finance.service';
import { FolioAdjustmentDto, ManualPaymentDto, ManualRefundDto } from '../../core/contracts';

class MockRefundDto {
  @IsInt() @Min(1) @Max(2000000000) amountVnd!: number;
  @IsString() @Length(8, 100) idempotencyKey!: string;
}

@ApiBearerAuth('access-token')
@ApiTags('Admin · Payments')
@Roles('ADMIN', 'MANAGER', 'RECEPTIONIST')
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly finance: FinanceService, private readonly online: OnlinePaymentService) { }
  @Get('online-orders') @Roles('ADMIN', 'MANAGER') orders(@Query('page') page?: string, @Query('pageSize') pageSize?: string, @Query('search') search?: string, @Query('status') status?: string) { return this.online.orders(readPagination(page, pageSize), { search, status }); }
  @Get('online-refunds') @Roles('ADMIN', 'MANAGER') refunds(@Query('page') page?: string, @Query('pageSize') pageSize?: string, @Query('review') review?: string, @Query('status') status?: string) { return this.online.refunds(readPagination(page, pageSize), review === '1', status); }
  @Get('refund-candidates') @Roles('ADMIN', 'MANAGER') candidates(@Query('page') page?: string, @Query('pageSize') pageSize?: string) { return this.finance.refundCandidates(readPagination(page, pageSize) ?? { page: 1, pageSize: 5 }); }
  @Get('online-refunds/:id') @Roles('ADMIN', 'MANAGER') refundDetail(@Param('id') id: string) { return this.online.refundDetails(id); }
  @Get('services/:code') servicePrice(@Param('code') code: string) { return this.finance.servicePrice(code); }
  @Post('online-orders/:id/reconcile') @Roles('ADMIN', 'MANAGER') reconcile(@Param('id') id: string, @Req() req: { user: { id: string } }) { return this.online.reconcile(id, req.user.id); }
  @Post('reservations/:code/vnpay-refund') @Roles('ADMIN', 'MANAGER') vnpayRefund(@Param('code') code: string, @Body() dto: MockRefundDto, @Req() req: { user: { id: string } }) { return this.online.vnpayRefund(code, dto.amountVnd, dto.idempotencyKey, req.user.id); }
  @Post('reservations/:code/mock-refund') @Roles('ADMIN', 'MANAGER') mockRefund(@Param('code') code: string, @Body() dto: MockRefundDto, @Req() req: { user: { id: string } }) { return this.online.mockRefund(code, dto.amountVnd, dto.idempotencyKey, req.user.id); }
  @Get() @ApiOperation({ summary: '[DB] Manual payment and refund ledger' }) list(@Query('page') page?: string, @Query('pageSize') pageSize?: string, @Query('kind') kind?: string, @Query('method') method?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('search') search?: string) { return this.finance.payments(readPagination(page, pageSize), { kind, method, from, to, search }); }
  @Get('reservations/:code/folio') @ApiOperation({ summary: '[DB] Invoice charges, payment totals, net balance' })
  folio(@Param('code') code: string) { return this.finance.folio(code); }
  @Post('reservations/:code/manual-payment') @ApiOperation({ summary: '[DB] Record actual cash/bank receipt (idempotent)', description: 'Never charges a card; bank reference required for transfers.' })
  record(@Param('code') code: string, @Body() dto: ManualPaymentDto, @Req() req: { user: { id: string } }) { return this.finance.recordPayment(code, dto, req.user.id); }
  @Post('reservations/:code/adjustments') @Roles('ADMIN', 'MANAGER')
  @ApiOperation({ summary: '[DB] Manager-approved folio debit/credit with audit trail' })
  adjust(@Param('code') code: string, @Body() dto: FolioAdjustmentDto, @Req() req: { user: { id: string } }) { return this.finance.adjustFolio(code, dto, req.user.id); }
  @Post('reservations/:code/manual-refund') @Roles('ADMIN', 'MANAGER')
  @ApiOperation({ summary: '[DB] Attest completed external refund (idempotent)', description: 'Operator MUST complete and independently verify money transfer before calling; no payment gateway.' })
  refund(@Param('code') code: string, @Body() dto: ManualRefundDto, @Req() req: { user: { id: string } }) { return this.finance.recordRefund(code, dto, req.user.id); }
}

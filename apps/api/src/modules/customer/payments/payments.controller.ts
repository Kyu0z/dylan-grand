import { Body, Controller, Get, HttpCode, Header, Param, Post, Query, Req, Ip } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { OnlinePaymentService } from '../../../core/online-payment.service';
import { SessionUser } from '../../../common/auth/auth.guard';
class PaymentAccessDto {
  @IsOptional() @IsString() @Length(32, 128) lookupToken?: string;
}
class SimulatePaymentDto extends PaymentAccessDto {
  @IsIn(['SUCCESS', 'FAILURE']) outcome!: 'SUCCESS' | 'FAILURE';
}
@ApiTags('Customer · Payments')
@Controller('payments')
export class CustomerPaymentsController {
  constructor(private readonly payments: OnlinePaymentService) { }
  @Get('methods') methods() { return this.payments.methods(); }
  @Post(':code/status') @HttpCode(200) @Header('Cache-Control', 'no-store')
  status(@Param('code') code: string, @Body() dto: PaymentAccessDto, @Req() req: { user?: SessionUser }) {
    return this.payments.status(code, dto.lookupToken, req.user?.role === 'CUSTOMER' ? req.user.id : undefined);
  }
  @Post(':code/start') start(@Param('code') code: string, @Body() dto: PaymentAccessDto, @Req() req: { user?: SessionUser }, @Ip() ip: string) {
    return this.payments.start(code, dto.lookupToken, req.user?.role === 'CUSTOMER' ? req.user.id : undefined, ip);
  }
  @Post(':code/simulate') simulate(@Param('code') code: string, @Body() dto: SimulatePaymentDto, @Req() req: { user?: SessionUser }) {
    return this.payments.simulate(code, dto.lookupToken, req.user?.role === 'CUSTOMER' ? req.user.id : undefined, dto.outcome);
  }
  @Get('vnpay/ipn') @HttpCode(200) @Header('Cache-Control', 'no-store') ipn(@Query() query: Record<string, unknown>) { return this.payments.ipn(query); }
}

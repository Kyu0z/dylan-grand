import { readPagination } from '../../core/pagination';
import { Body, Controller, Get, Header, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.guard';
import { BookingService } from '../../core/booking.service';
import { AssignRoomDto, ExtendStayDto, ExtendStayQuoteDto, LateArrivalDto, NoShowDto } from '../../core/contracts';

@ApiBearerAuth('access-token')
@ApiTags('Admin · Front Desk')
@Roles('ADMIN', 'MANAGER', 'RECEPTIONIST')
@Controller('admin/front-desk')
export class AdminFrontDeskController {
  constructor(private readonly bookings: BookingService) { }
  @Get() @ApiOperation({ summary: '[DB] Arrivals / In-house / Departures' }) list(@Query('page') page?: string, @Query('pageSize') pageSize?: string, @Query('tab') tab = 'arrivals', @Query('search') search = '', @Query('focus') focus = '') {
    const request = readPagination(page, pageSize);
    return request ? this.bookings.pagedFrontDesk(request, tab, search, focus) : this.bookings.frontDesk();
  }
  @Get('reservations/:code/room-options') @Header('Cache-Control', 'no-store')
  roomOptions(@Param('code') code: string, @Query('cursor') cursor?: string, @Query('search') search?: string, @Query('selected') selected?: string) { return this.bookings.assignableRoomOptions(code, cursor, search, selected); }
  @Post('reservations/:code/assign-room') @ApiOperation({ summary: '[DB] Assign or transfer room; check continuity and housekeeping' })
  assign(@Param('code') code: string, @Body() dto: AssignRoomDto, @Req() req: { user: { id: string } }) { return this.bookings.assignRoom(code, dto, req.user.id); }
  @Post('reservations/:code/check-in') @ApiOperation({ summary: '[DB] Check in confirmed reservation into inspected room' })
  checkIn(@Param('code') code: string, @Req() req: { user: { id: string } }) { return this.bookings.checkIn(code, req.user.id); }
  @Post('reservations/:code/check-out') @ApiOperation({ summary: '[DB] Check out once folio settled; make room Dirty' })
  checkOut(@Param('code') code: string, @Req() req: { user: { id: string } }) { return this.bookings.checkOut(code, req.user.id); }
  @Post('reservations/:code/no-show') @ApiOperation({ summary: '[DB] Manually mark no-show after the accepted arrival hold expires' })
  noShow(@Param('code') code: string, @Body() dto: NoShowDto, @Req() req: { user: { id: string } }) { return this.bookings.noShow(code, dto, req.user.id); }
  @Post('reservations/:code/late-arrival') @ApiOperation({ summary: '[DB] Record arrival contact or agreed arrival within the accepted room hold' })
  late(@Param('code') code: string, @Body() dto: LateArrivalDto, @Req() req: { user: { id: string } }) { return this.bookings.noteLateArrival(code, dto, req.user.id); }
  @Get('reservations/:code')
  detail(@Param('code') code: string) { return this.bookings.frontDeskDetail(code); }
  @Post('reservations/:code/extend/quote')
  extendQuote(@Param('code') code: string, @Body() dto: ExtendStayQuoteDto) { return this.bookings.extendQuote(code, dto); }
  @Post('reservations/:code/extend') @ApiOperation({ summary: '[DB] Extend stay with room availability check and new nightly charges' })
  extend(@Param('code') code: string, @Body() dto: ExtendStayDto, @Req() req: { user: { id: string } }) { return this.bookings.extend(code, dto, req.user.id); }
}

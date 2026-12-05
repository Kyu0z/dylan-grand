import { readPagination } from '../../core/pagination';
import { Body, Controller, Get, Param, Patch, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.guard';
import { FinanceService } from '../../core/finance.service';
import { ReviewResponseDto } from '../../core/contracts';
@ApiBearerAuth('access-token')
@ApiTags('Admin · Guests & Reviews')
@Roles('ADMIN', 'MANAGER', 'RECEPTIONIST')
@Controller('admin/guests')
export class AdminGuestsController {
    constructor(private readonly finance: FinanceService) { }
    @Get()
    @ApiOperation({ summary: '[DB] Guest directory and completed stay counts' })
    list(
    @Query('page')
    page?: string, 
    @Query('pageSize')
    pageSize?: string, 
    @Query('search')
    search?: string) { return this.finance.guests(readPagination(page, pageSize), search); }
    @Get('reviews')
    @ApiOperation({ summary: '[DB] Reviews from verified completed bookings' })
    reviews(
    @Query('page')
    page?: string, 
    @Query('pageSize')
    pageSize?: string, 
    @Query('guestId')
    guestId?: string, 
    @Query('status')
    status?: string, 
    @Query('stars')
    stars?: string) { return this.finance.reviews(readPagination(page, pageSize), guestId, status, stars); }
    @Get(':id')
    @ApiOperation({ summary: '[DB] Guest profile and booking history' })
    detail(
    @Param('id')
    id: string) { return this.finance.guestDetail(id); }
    @Patch('reviews/:id')
    @Roles('ADMIN', 'MANAGER')
    @ApiOperation({ summary: '[DB] Moderate/respond to review' })
    respond(
    @Param('id')
    id: string, 
    @Body()
    dto: ReviewResponseDto, 
    @Req()
    req: {
        user: {
            id: string;
        };
    }) { return this.finance.reviewResponse(id, dto, req.user.id); }
}

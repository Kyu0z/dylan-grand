import { Body, Controller, Get, Param, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, type SessionUser } from '../../common/auth/auth.guard';
import { HotelService } from '../../core/hotel.service';
import { UpdateHousekeepingDto } from './dto/admin-contract.dto';

@ApiBearerAuth('access-token')
@ApiTags('Admin · Housekeeping')
@Roles('ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING')
@Controller('admin/housekeeping')
export class AdminHousekeepingController {
  constructor(private readonly hotel: HotelService) {}

  @Get()
  @ApiOperation({ summary: '[DB] Housekeeping board' })
  list() {
    return this.hotel.housekeeping();
  }

  @Patch('rooms/:number')
  @Roles('ADMIN', 'MANAGER', 'HOUSEKEEPING')
  @ApiOperation({ summary: '[DB] Housekeeping transitions; inspection and rework require manager or admin' })
  update(
    @Param('number') number: string,
    @Body() dto: UpdateHousekeepingDto,
    @Req() req: { user: SessionUser },
  ) {
    return this.hotel.updateCleaning(number, dto, req.user.id, req.user.role);
  }
}

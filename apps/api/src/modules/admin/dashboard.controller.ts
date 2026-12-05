import { Controller, Get, Header, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, type SessionUser } from '../../common/auth/auth.guard';
import { ReportService } from '../../core/report.service';

@ApiBearerAuth('access-token')
@ApiTags('Admin · Dashboard')
@Roles('ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING')
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly reports: ReportService) {}
  @Get() @ApiOperation({ summary: '[DB] Operational overview for current hotel-local day' })
  @Header('Cache-Control', 'no-store')
  overview(@Req() req: { user: SessionUser }) { return this.reports.dashboard(req.user.role); }
}

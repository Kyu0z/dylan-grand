import { paginate, readPagination } from '../../core/pagination';
import { BadRequestException, Body, Controller, Get, Patch, Param, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { HotelService } from '../../core/hotel.service';
import type { Prisma } from '../../generated/prisma/client';
import { UpdateHotelDto } from './dto/admin-contract.dto';

@ApiBearerAuth('access-token')
@ApiTags('Admin · Hotel')
@Roles('ADMIN', 'MANAGER')
@Controller('admin/hotel')
export class AdminHotelController {
  constructor(private readonly hotel: HotelService, private readonly db: PrismaService) { }
  @Get() @ApiOperation({ summary: '[DB] Property settings' }) details() { return this.hotel.hotel(); }
  @Get('inquiries') @ApiOperation({ summary: 'List guest enquiries' })
  async inquiries(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    const request = readPagination(page, pageSize);
    if (status !== undefined && !['all', 'pending', 'done'].includes(status)) {
      throw new BadRequestException('Invalid enquiry status.');
    }
    if (q !== undefined && (typeof q !== 'string' || q.length > 200)) {
      throw new BadRequestException('Invalid enquiry search.');
    }
    const search = q?.trim();
    const where: Prisma.ContactInquiryWhereInput = {
      ...(status === 'pending' ? { resolved: false } : status === 'done' ? { resolved: true } : {}),
      ...(search ? {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { topic: { contains: search, mode: 'insensitive' } },
          { message: { contains: search, mode: 'insensitive' } },
        ],
      } : {}),
    };
    const orderBy = [{ resolved: 'asc' as const }, { createdAt: 'desc' as const }, { id: 'desc' as const }];
    if (!request) return this.db.contactInquiry.findMany({ where, orderBy, take: 200 });
    const [result, pending, done] = await Promise.all([
      paginate(request, () => this.db.contactInquiry.count({ where }), (skip, take) => this.db.contactInquiry.findMany({ where, orderBy, skip, take })),
      this.db.contactInquiry.count({ where: { resolved: false } }),
      this.db.contactInquiry.count({ where: { resolved: true } }),
    ]);
    return { ...result, counts: { pending, done } };
  }
  @Patch('inquiries/:id/resolve') @ApiOperation({ summary: 'Mark enquiry handled' })
  resolve(@Param('id') id: string, @Req() req: { user: { id: string; }; }) { return this.db.$transaction(async tx => { const record = await tx.contactInquiry.update({ where: { id }, data: { resolved: true, resolvedAt: new Date() } }); await tx.auditLog.create({ data: { actorId: req.user.id, operation: 'RESOLVE_ENQUIRY', entity: 'ContactInquiry', entityId: id } }); return record; }); }
  @Patch() @ApiOperation({ summary: '[DB] Update property name or contact email' })
  update(@Body() dto: UpdateHotelDto, @Req() req: { user: { id: string; }; }) { return this.hotel.updateHotel(dto, req.user.id); }
}

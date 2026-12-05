import { BadRequestException, Controller, Get, Query, Header } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';

const SIZE = 5;
type Option = {
  value: string;
  labelEn: string;
  labelVi: string;
  detailEn?: string;
  detailVi?: string;
  bookingStatus?: string;
};
function page<T>(records: T[], map: (record: T) => Option, selected: T | null = null) {
  const items = records.slice(0, SIZE).map(map);
  return { items, nextCursor: records.length > SIZE ? items[SIZE - 1]!.value : null, selected: selected ? map(selected) : null };
}
function queryText(value: string | undefined, max: number) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > max) throw new BadRequestException('Invalid option query.');
  return value.trim();
}

@ApiTags('Admin · Select options')
@ApiBearerAuth('access-token')
@Roles('ADMIN', 'MANAGER', 'RECEPTIONIST')
@Controller('admin/options')
export class AdminOptionsController {
  constructor(private readonly db: PrismaService) { }

  @Get('room-types') @Header('Cache-Control', 'no-store') @Roles('ADMIN', 'MANAGER')
  allRoomTypes(@Query('cursor') cursor?: string, @Query('search') search?: string, @Query('selected') selected?: string) {
    return this.roomTypes(false, cursor, search, selected);
  }
  @Get('published-room-types') @Header('Cache-Control', 'no-store')
  publishedRoomTypes(@Query('cursor') cursor?: string, @Query('search') search?: string, @Query('selected') selected?: string) {
    return this.roomTypes(true, cursor, search, selected);
  }
  private async roomTypes(published: boolean, cursor?: string, search?: string, selected?: string) {
    const after = queryText(cursor, 40), q = queryText(search, 120), chosen = queryText(selected, 40);
    const base = published ? { isPublished: true } : {};
    const contains = { contains: q, mode: 'insensitive' as const };
    const select = { code: true, nameEn: true, nameVi: true } as const;
    const records = await this.db.roomType.findMany({ where: { ...base, ...(after ? { code: { gt: after } } : {}), ...(q ? { OR: [{ code: contains }, { nameEn: contains }, { nameVi: contains }] } : {}) }, select, orderBy: { code: 'asc' }, take: SIZE + 1 });
    const pinned = chosen && !records.slice(0, SIZE).some(r => r.code === chosen) ? await this.db.roomType.findFirst({ where: { ...base, code: chosen }, select }) : null;
    return page(records, r => ({ value: r.code, labelEn: r.nameEn, labelVi: r.nameVi }), pinned);
  }

  @Get('physical-rooms') @Header('Cache-Control', 'no-store') @Roles('ADMIN', 'MANAGER')
  async physicalRooms(@Query('cursor') cursor?: string, @Query('search') search?: string, @Query('selected') selected?: string) {
    const after = queryText(cursor, 20), q = queryText(search, 120), chosen = queryText(selected, 20);
    const select = { number: true } as const;
    const records = await this.db.physicalRoom.findMany({ where: { number: { ...(after ? { gt: after } : {}), ...(q ? { contains: q, mode: 'insensitive' } : {}) } }, select, orderBy: { number: 'asc' }, take: SIZE + 1 });
    const pinned = chosen && !records.slice(0, SIZE).some(r => r.number === chosen) ? await this.db.physicalRoom.findUnique({ where: { number: chosen }, select }) : null;
    return page(records, r => ({ value: r.number, labelEn: r.number, labelVi: r.number }), pinned);
  }

  @Get('reservations') @Header('Cache-Control', 'no-store')
  async reservations(@Query('cursor') cursor?: string, @Query('search') search?: string, @Query('selected') selected?: string) {
    const after = queryText(cursor, 40), q = queryText(search, 120), chosen = queryText(selected, 40);
    const contains = { contains: q, mode: 'insensitive' as const };
    const select = {
      code: true,
      status: true,
      guest: { select: { name: true, phone: true, email: true } },
      room: { select: { number: true } },
    } as const;
    const records = await this.db.booking.findMany({
      where: {
        ...(after ? { code: { gt: after } } : {}),
        ...(q ? {
          OR: [
            { code: contains },
            { guest: { name: contains } },
            { guest: { phone: contains } },
            { guest: { email: contains } },
            { room: { number: contains } },
          ],
        } : {}),
      },
      select,
      orderBy: { code: 'asc' },
      take: SIZE + 1,
    });
    const pinned = chosen && !records.slice(0, SIZE).some(r => r.code === chosen)
      ? await this.db.booking.findUnique({ where: { code: chosen }, select })
      : null;
    return page(records, r => {
      const label = `${r.code} · ${r.guest.name} · ${r.room.number}`;
      const contact = [r.guest.phone, r.guest.email].filter(Boolean).join(' · ');
      return {
        value: r.code,
        labelEn: label,
        labelVi: label,
        detailEn: contact || 'No contact information',
        detailVi: contact || 'Chưa có thông tin liên hệ',
        bookingStatus: r.status,
      };
    }, pinned);
  }

  @Get('services') @Header('Cache-Control', 'no-store')
  async services(@Query('cursor') cursor?: string, @Query('search') search?: string, @Query('selected') selected?: string) {
    const after = queryText(cursor, 40), q = queryText(search, 120), chosen = queryText(selected, 40);
    const contains = { contains: q, mode: 'insensitive' as const };
    const select = { code: true, name: true, nameVi: true } as const;
    const records = await this.db.extraService.findMany({ where: { isActive: true, ...(after ? { code: { gt: after } } : {}), ...(q ? { OR: [{ code: contains }, { name: contains }, { nameVi: contains }] } : {}) }, select, orderBy: { code: 'asc' }, take: SIZE + 1 });
    const pinned = chosen && !records.slice(0, SIZE).some(r => r.code === chosen) ? await this.db.extraService.findFirst({ where: { isActive: true, code: chosen }, select }) : null;
    return page(records, r => ({ value: r.code, labelEn: r.name, labelVi: r.nameVi || r.name }), pinned);
  }
}

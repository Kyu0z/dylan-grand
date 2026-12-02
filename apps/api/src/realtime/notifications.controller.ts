import { BadRequestException, Controller, Get, Post, Query, Param, Req } from '@nestjs/common';
import { Roles, type SessionUser } from '../common/auth/auth.guard';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from './realtime.service';

type Request = { user: SessionUser };
type Notice = { id: string; kind: string; scope: string; bookingCode: string | null; roomNumber: string | null; createdAt: Date; read: boolean };
function eventId(raw: string): bigint {
  if (!/^\d{1,19}$/.test(raw) || BigInt(raw) > 9223372036854775807n || BigInt(raw) < 1n) throw new BadRequestException('Invalid notification ID.');
  return BigInt(raw);
}
@Controller('admin/notifications')
@Roles('ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING')
export class NotificationsController {
  constructor(private readonly db: PrismaService, private readonly realtime: RealtimeService) { }
  @Get()
  async list(@Req() { user }: Request, @Query('cursor') cursor?: string, @Query('unread') unread?: string) {
    const before = cursor ? eventId(cursor) : null;
    const onlyUnread = unread === 'true';
    const [rows, count] = await Promise.all([
      this.db.$queryRaw<Notice[]>`SELECT e.id::text, e.kind, e.scope, e."bookingCode", e."roomNumber", e."createdAt", (r."eventId" IS NOT NULL) AS read
        FROM "AdminEvent" e LEFT JOIN "AdminEventRead" r ON r."eventId" = e.id AND r."userId" = ${user.id}
        WHERE e.notification AND ${user.role} = ANY(e.audience) AND (${before}::bigint IS NULL OR e.id < ${before}::bigint)
        AND (NOT ${onlyUnread} OR r."eventId" IS NULL) ORDER BY e.id DESC LIMIT 6`,
      this.db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM "AdminEvent" e WHERE e.notification AND ${user.role} = ANY(e.audience) AND NOT EXISTS (SELECT 1 FROM "AdminEventRead" r WHERE r."eventId" = e.id AND r."userId" = ${user.id})`,
    ]);
    const items = rows.slice(0, 5);
    return { items, nextCursor: rows.length > 5 ? items[4]!.id : null, unreadCount: count[0]?.total ?? 0 };
  }
  @Get('revision')
  async revision(@Req() { user }: Request) {
    const [row] = await this.db.$queryRaw<{ revision: string }[]>`SELECT concat(coalesce(max(id),0), ':', count(*)) AS revision FROM "AdminEvent" WHERE ${user.role} = ANY(audience)`;
    return { revision: row?.revision ?? '0:0' };
  }
  @Post('read-all')
  async readAll(@Req() { user }: Request) {
    await this.db.$executeRaw`INSERT INTO "AdminEventRead" ("eventId", "userId") SELECT id, ${user.id} FROM "AdminEvent" WHERE notification AND ${user.role} = ANY(audience) ON CONFLICT DO NOTHING`;
    this.realtime.notifyRead(user.id);
    return { ok: true };
  }
  @Post(':id/read')
  async read(@Req() { user }: Request, @Param('id') id: string) {
    await this.db.$executeRaw`INSERT INTO "AdminEventRead" ("eventId", "userId") SELECT id, ${user.id} FROM "AdminEvent" WHERE id = ${eventId(id)} AND notification AND ${user.role} = ANY(audience) ON CONFLICT DO NOTHING`;
    this.realtime.notifyRead(user.id);
    return { ok: true };
  }
}

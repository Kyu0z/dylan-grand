import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { Client } from 'pg';
import type { Server as HttpServer } from 'node:http';
import { AuthService } from '../core/auth.service';
import { PrismaService } from '../database/prisma.service';

const staffRoles = ['ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING'];
const bookingRoles = ['ADMIN', 'MANAGER', 'RECEPTIONIST'];
const operations = ['viewing', 'check-in', 'check-out', 'assign', 'arrival', 'extend', 'no-show', 'payment', 'refund', 'edit'];
export type EventRow = { id: string; kind: string; scope: string; bookingCode: string | null; roomNumber: string | null; audience: string[]; notification: boolean; createdAt: Date };
type Peer = { userId: string; name: string; operation: string; code: string; expires: number };

@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private io?: Server;
  private listener?: Client;
  private ready = false;
  private stopped = false;
  private retry?: ReturnType<typeof setTimeout>;
  private sweep?: ReturnType<typeof setInterval>;
  private authSweep?: ReturnType<typeof setInterval>;
  private peers = new Map<string, Peer>();
  constructor(private readonly db: PrismaService, private readonly auth: AuthService) { }

  attach(http: HttpServer, origins: string[]) {
    const io = this.io = new Server(http, {
      path: '/socket.io', transports: ['websocket'], cors: { origin: origins },
      allowRequest: (req, callback) => callback(null, Boolean(req.headers.origin && origins.includes(req.headers.origin))),
      maxHttpBufferSize: 8192,
    });
    io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth?.token;
        if (typeof token !== 'string' || token.length > 8192) throw new Error();
        const user = await this.auth.verify(token);
        if (!staffRoles.includes(user.role)) throw new Error();
        const profile = await this.db.user.findUnique({ where: { id: user.id }, select: { fullName: true } });
        socket.data = { token, user, name: profile?.fullName || 'Staff' };
        next();
      } catch { next(new Error('Unauthorized')); }
    });
    io.on('connection', socket => {
      const user = socket.data.user as { id: string; role: string };
      void socket.join(`role:${user.role}`);
      void socket.join(`user:${user.id}`);
      socket.emit('sync:status', { ready: this.ready });
      let presenceWindow = 0, presenceRequests = 0;
      let presenceSequence = 0;
      socket.on('presence:set', async (value: unknown) => {
        if (!bookingRoles.includes(user.role)) return;
        if (Date.now() - presenceWindow >= 1000) { presenceWindow = Date.now(); presenceRequests = 0; }
        if (++presenceRequests > 20) return;
        const sequence = ++presenceSequence;
        const input = value as { code?: unknown; operation?: unknown } | null;
        if (!input || typeof input.code !== 'string' || typeof input.operation !== 'string' || !/^[A-Z0-9-]{1,40}$/.test(input.code) || !operations.includes(input.operation)) return;
        const previous = this.peers.get(socket.id);
        if (previous?.code === input.code && previous.operation === input.operation) { previous.expires = Date.now() + 45_000; return; }
        if (previous?.code !== input.code) {
          const booking = await this.db.booking.findUnique({ where: { code: input.code }, select: { id: true } }).catch(() => null);
          if (!booking || !socket.connected || sequence !== presenceSequence) return;
        }
        if (!socket.connected) return;
        this.clearPeer(socket.id, input.code);
        this.peers.set(socket.id, { userId: user.id, name: String(socket.data.name), code: input.code, operation: input.operation, expires: Date.now() + 45_000 });
        void socket.join(`booking:${input.code}`);
        this.broadcastPresence(input.code);
      });
      socket.on('presence:clear', () => { presenceSequence++; this.clearPeer(socket.id); });
      socket.on('disconnect', () => { presenceSequence++; this.clearPeer(socket.id); });
    });
    this.sweep = setInterval(() => {
      for (const [id, peer] of this.peers) if (peer.expires <= Date.now()) this.clearPeer(id);
    }, 5000);
    this.authSweep = setInterval(() => { for (const socket of io.sockets.sockets.values()) void this.revalidate(socket); }, 60_000);
    this.authSweep.unref();
    this.sweep.unref();
    void this.listen();
  }
  private async revalidate(socket: Socket) {
    try {
      const user = await this.auth.verify(String(socket.data.token));
      if (user.id !== socket.data.user.id || user.role !== socket.data.user.role || !staffRoles.includes(user.role)) socket.disconnect(true);
    } catch { socket.disconnect(true); }
  }
  private broadcastPresence(code: string) {
    const peers = [...this.peers.values()].filter(peer => peer.code === code && peer.expires > Date.now()).map(({ userId, name, operation }) => ({ userId, name, operation }));
    this.io?.to(`booking:${code}`).emit('presence:state', { code, peers });
  }
  private clearPeer(id: string, retainCode?: string) {
    const old = this.peers.get(id);
    if (!old || old.code === retainCode) return;
    this.peers.delete(id);
    void this.io?.sockets.sockets.get(id)?.leave(`booking:${old.code}`);
    this.broadcastPresence(old.code);
  }
  private setReady(ready: boolean) {
    this.ready = ready;
    this.io?.emit('sync:status', { ready });
  }
  private async listen() {
    if (this.stopped) return;
    const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
    let valid = false;
    try {
      const direct = new URL(url || '');
      const main = new URL(process.env.DATABASE_URL || '');
      valid = !direct.hostname.includes('-pooler') && direct.hostname === main.hostname.replace('-pooler.', '.') && direct.pathname === main.pathname;
    } catch { /* Invalid connection URL; use REST fallback. */ }
    if (!url || !valid) {
      this.logger.warn('Realtime requires a direct PostgreSQL URL. REST fallback remains available.');
      return;
    }
    const client = new Client({ connectionString: url, connectionTimeoutMillis: 10_000, keepAlive: true });
    this.listener = client;
    let failed = false;
    const disconnect = () => {
      if (failed || this.stopped) return;
      failed = true;
      this.setReady(false);
      void client.end().catch(() => undefined);
      this.retry = setTimeout(() => void this.listen(), 5000);
      this.retry.unref();
    };
    client.on('error', disconnect);
    client.on('end', disconnect);
    client.on('notification', message => {
      if (message.channel === 'dgh_staff_session' && message.payload) {
        this.io?.in(`user:${message.payload}`).disconnectSockets(true);
      } else if (message.channel === 'dgh_admin_event' && /^\d+$/.test(message.payload || '')) {
        void this.publish(message.payload!).catch(() => this.io?.emit('sync:resync'));
      }
    });
    try {
      await client.connect();
      await client.query('LISTEN dgh_admin_event; LISTEN dgh_staff_session');
      if (!failed && !this.stopped) this.setReady(true);
    } catch { disconnect(); }
  }
  notifyRead(userId: string) { this.io?.to(`user:${userId}`).emit('notifications:read'); }
  private async publish(id: string) {
    const [row] = await this.db.$queryRaw<EventRow[]>`SELECT id::text, kind, scope, "bookingCode", "roomNumber", audience, notification, "createdAt" FROM "AdminEvent" WHERE id = ${BigInt(id)}`;
    if (!row) return;
    const { audience, ...event } = row;
    this.io?.to(audience.map(role => `role:${role}`)).emit('admin:event', event);
  }
  async onModuleDestroy() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    if (this.sweep) clearInterval(this.sweep);
    if (this.authSweep) clearInterval(this.authSweep);
    this.io?.disconnectSockets(true);
    await this.listener?.end().catch(() => undefined);
  }
}

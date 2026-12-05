import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { adminApiBase, useAdminAuth } from './admin-auth';

export type AdminEvent = { id: string; kind: string; scope: string; bookingCode?: string | null; roomNumber?: string | null; notification?: boolean; createdAt?: string };
export type Peer = { userId: string; name: string; operation: string };
type Listener = (events: AdminEvent[]) => void;
type Presence = { code: string; operation: string };
type LiveContext = { status: 'live' | 'connecting' | 'offline'; subscribe: (fn: Listener) => () => void; setPresence: (value: Presence | null) => void; peers: { code: string; peers: Peer[] } };
const empty = { code: '', peers: [] as Peer[] };
const Context = createContext<LiveContext>({ status: 'offline', subscribe: () => () => { }, setPresence: () => { }, peers: empty });
const resync: AdminEvent = { id: '', kind: 'RESYNC', scope: '*' };

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, api, getAccessToken, refresh } = useAdminAuth();
  const [status, setStatus] = useState<LiveContext['status']>('offline');
  const [peers, setPeers] = useState(empty);
  const socket = useRef<Socket | null>(null);
  const desired = useRef<Presence | null>(null);
  const listeners = useRef(new Set<Listener>());
  const subscribe = useCallback((fn: Listener) => { listeners.current.add(fn); return () => { listeners.current.delete(fn); }; }, []);
  const setPresence = useCallback((value: Presence | null) => {
    if (desired.current?.code !== value?.code) setPeers(empty);
    desired.current = value;
    if (socket.current?.connected) {
      if (value) socket.current.emit('presence:set', value);
      else socket.current.emit('presence:clear');
    }
  }, []);
  useEffect(() => {
    if (!user || !adminApiBase) { setStatus('offline'); setPeers(empty); return; }
    let active = true, ready = false, revision: string | undefined, checking = false;
    let batch: AdminEvent[] = [];
    let timer: number | undefined;
    const seen = new Set<string>();
    const publish = (event: AdminEvent) => {
      if (!active) return;
      if (event.id && seen.has(event.id)) return;
      if (event.id) { seen.add(event.id); if (seen.size > 1000) seen.delete(seen.values().next().value!); }
      batch.push(event);
      if (timer === undefined) timer = window.setTimeout(() => {
        timer = undefined; const events = batch; batch = [];
        for (const fn of listeners.current) fn(events);
      }, 250);
    };
    const check = async () => {
      if (!active || ready || checking || document.hidden) return;
      checking = true;
      try {
        const result = await api<{ revision: string }>('/admin/notifications/revision', { silentError: true });
        if (active && !ready && (revision === undefined || revision !== result.revision)) { revision = result.revision; publish(resync); }
      } catch { /* preserve visible data; retry next interval */ }
      finally { checking = false; }
    };
    const connection = io(new URL(adminApiBase).origin, {
      path: '/socket.io', transports: ['websocket'], autoConnect: false,
      auth: callback => callback({ token: getAccessToken() }), reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 10000,
    });
    socket.current = connection;
    setStatus('connecting');
    connection.on('connect', () => {
      if (!active) return;
      ready = false; revision = undefined; setStatus('connecting');
      if (desired.current) connection.emit('presence:set', desired.current);
    });
    connection.on('sync:status', (value: { ready: boolean }) => {
      if (!active) return;
      ready = value.ready === true;
      setStatus(ready ? 'live' : 'connecting');
      publish(resync);
      if (!ready) void check();
    });
    connection.on('admin:event', publish);
    connection.on('notifications:read', () => publish({ id: '', kind: 'READ_CHANGED', scope: 'notifications' }));
    connection.on('sync:resync', () => publish(resync));
    connection.on('presence:state', (value: { code: string; peers: Peer[] }) => { if (active && value.code === desired.current?.code) setPeers(value); });
    const lost = () => { if (!active) return; ready = false; revision = undefined; setStatus('offline'); setPeers(empty); void check(); };
    connection.on('disconnect', lost);
    connection.on('connect_error', lost);
    connection.connect();
    const fallback = window.setInterval(() => { if (!ready) void check(); if (!connection.connected && !connection.active && getAccessToken()) { void refresh().then(() => { if (active && getAccessToken()) connection.connect(); }); } }, 60_000);
    const presence = window.setInterval(() => { if (connection.connected && desired.current && !document.hidden) connection.emit('presence:set', desired.current); }, 15_000);
    const visible = () => {
      if (document.hidden) { if (connection.connected) connection.emit('presence:clear'); return; }
      if (connection.connected && desired.current) connection.emit('presence:set', desired.current);
      // A live socket already delivers invalidations while the tab is hidden.
      // Reconnect / sync:resync handles gaps; only fallback needs a foreground check.
      if (!ready) void check();
    };
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; if (timer !== undefined) clearTimeout(timer); clearInterval(fallback); clearInterval(presence); document.removeEventListener('visibilitychange', visible); connection.removeAllListeners(); connection.disconnect(); socket.current = null; desired.current = null; };
  }, [user?.id, user?.role, api, getAccessToken, refresh]);
  return <Context.Provider value={{ status, subscribe, setPresence, peers }}>{children}</Context.Provider>;
}
export const useRealtime = () => useContext(Context);

export function relevant(path: string, event: AdminEvent) {
  if (event.scope === '*') return true;
  const route = path.split('?')[0] || '';
  const code = route.match(/\/reservations\/(DGH-[A-Z0-9-]+)(?:\/|$)/)?.[1];
  if (code && event.bookingCode && event.bookingCode !== code) return false;
  const scopes = ['booking', 'payment', 'service', 'room', 'catalog'];
  if (route.startsWith('/admin/front-desk')) return scopes.includes(event.scope) || event.scope === 'guest';
  if (route.startsWith('/admin/reservations')) return scopes.includes(event.scope) || event.scope === 'guest';
  if (route.startsWith('/admin/payments')) return ['booking', 'payment', 'service', 'guest', 'catalog'].includes(event.scope);
  if (route.startsWith('/admin/housekeeping')) return ['room', 'booking'].includes(event.scope);
  if (route.startsWith('/admin/inventory') || route.startsWith('/admin/dashboard')) return scopes.includes(event.scope);
  if (route.startsWith('/admin/reports')) return scopes.includes(event.scope) || event.scope === 'guest';
  if (route.startsWith('/admin/guests')) return ['booking', 'guest'].includes(event.scope);
  if (route.startsWith('/admin/hotel')) return ['hotel', 'catalog'].includes(event.scope);
  if (route.startsWith('/admin/physical-rooms')) return ['room', 'catalog'].includes(event.scope);
  if (route.startsWith('/admin/pricing') || route.startsWith('/admin/room-types') || route.startsWith('/admin/promotions')) return event.scope === 'catalog';
  return false;
}
export function useLiveRefresh(path: string | null, reload: () => void, enabled = true) {
  const { subscribe } = useRealtime();
  useEffect(() => {
    if (!path || !enabled) return;
    return subscribe(events => { if (events.some(event => relevant(path, event))) reload(); });
  }, [path, reload, enabled, subscribe]);
}
export function useBookingPresence(code: string, operation = 'viewing') {
  const { setPresence, peers } = useRealtime();
  const { user } = useAdminAuth();
  useEffect(() => { if (!code) return; setPresence({ code, operation }); return () => setPresence(null); }, [code, operation, setPresence]);
  return peers.code === code ? peers.peers.filter(peer => peer.userId !== user?.id).filter((peer, index, all) => all.findIndex(p => p.userId === peer.userId) === index) : [];
}
export function usePeerList(code: string) {
  const { peers } = useRealtime();
  const { user } = useAdminAuth();
  return peers.code === code ? peers.peers.filter(peer => peer.userId !== user?.id).filter((peer, index, all) => all.findIndex(p => p.userId === peer.userId) === index) : [];
}
export function useBookingStale(code: string, roomNumber = '', includeRates = false) {
  const { subscribe } = useRealtime();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!code) return;
    return subscribe(events => { if (events.some(e => e.scope === '*' || (e.bookingCode === code && ['booking', 'payment', 'service', 'guest'].includes(e.scope)) || (e.scope === 'room' && (!roomNumber || !e.roomNumber || e.roomNumber === roomNumber)) || (includeRates && (e.scope === 'catalog' || (e.scope === 'booking' && Boolean(roomNumber) && e.roomNumber === roomNumber))))) setRevision(n => n + 1); });
  }, [code, roomNumber, includeRates, subscribe]);
  return revision;
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminAuth, canAccess } from '../lib/admin-auth';
import { useRealtime } from '../lib/realtime';
import { useLocale } from '../lib/locale';
import { L, type Localized } from '../lib/domain';
import { Button, Icon } from './ui';

type Notice = { id: string; kind: string; scope: string; bookingCode: string | null; roomNumber: string | null; createdAt: string; read: boolean };
type Page = { items: Notice[]; nextCursor: string | null; unreadCount: number };
const labels: Record<string, Localized> = {
  BOOKING_CONFIRMED: L('New confirmed reservation', 'Đặt phòng mới đã xác nhận'), BOOKING_CANCELLED: L('Reservation cancelled', 'Đặt phòng đã hủy'),
  CHECK_IN: L('Guest checked in', 'Khách đã nhận phòng'), CHECK_OUT: L('Guest checked out', 'Khách đã trả phòng'),
  EXTEND_STAY: L('Stay extended', 'Đã gia hạn lưu trú'), ROOM_TRANSFER: L('Room assignment changed', 'Đã thay đổi phòng'),
  NO_SHOW: L('No-show recorded', 'Đã xác nhận không đến'), NO_SHOW_DUE: L('Reservation awaiting no-show', 'Đặt phòng chờ xác nhận không đến'),
  ARRIVAL_UPDATED: L('Arrival information updated', 'Đã cập nhật giờ đến'), ROOM_DIRTY: L('Room needs cleaning', 'Phòng cần dọn'),
  ROOM_CLEAN: L('Room cleaned', 'Phòng đã dọn'), ROOM_INSPECTED: L('Room inspected', 'Phòng đã kiểm tra'),
  MAINTENANCE_CHANGED: L('Maintenance updated', 'Lịch bảo trì đã thay đổi'), PAYMENT_RECORDED: L('Payment recorded', 'Đã ghi nhận thanh toán'),
  REFUND_COMPLETED: L('Refund completed', 'Đã hoàn tiền'), REFUND_REQUIRED: L('Refund needs review', 'Có khoản cần xem xét hoàn tiền'),
  PAYMENT_REVIEW: L('Payment needs reconciliation', 'Giao dịch cần đối soát'), REFUND_REVIEW: L('Refund needs reconciliation', 'Hoàn tiền cần đối soát'),
};
const target = (notice: Notice) => notice.scope === 'room' ? (notice.kind === 'MAINTENANCE_CHANGED' ? '/inventory' : '/housekeeping') : notice.scope === 'payment' ? '/payments' : notice.kind === 'NO_SHOW_DUE' ? '/front-desk' : '/reservations';
export function NotificationCenter({ go }: { go: (path: string) => void }) {
  const { t, language } = useLocale();
  const { user, api } = useAdminAuth();
  const { status, subscribe } = useRealtime();
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [mutating, setMutating] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const inFlight = useRef(false);
  const alive = useRef(true);
  const loaded = useRef<Notice[]>([]);
  const loadedCursor = useRef<string | null>(null);
  const openRef = useRef(false);
  openRef.current = open;
  const load = useCallback(async (next: string | null = null, preserve = false) => {
    if (next && inFlight.current) return;
    const current = ++sequence.current;
    inFlight.current = true; setBusy(true); setFailed(false);
    try {
      const query = new URLSearchParams({ unread: String(unreadOnly) });
      if (next) query.set('cursor', next);
      const result = await api<Page>(`/admin/notifications?${query}`, { silentError: true });
      if (!alive.current || current !== sequence.current) return;
      const old = loaded.current;
      let merged = result.items;
      let nextCursor = result.nextCursor;
      if (next) {
        const known = new Set(old.map(item => item.id));
        merged = [...old, ...result.items.filter(item => !known.has(item.id))];
      } else if (preserve && old.length > 5 && result.items.some(item => old.some(existing => existing.id === item.id))) {
        const first = new Set(result.items.map(item => item.id));
        const smallest = result.items.at(-1)?.id;
        merged = [...result.items, ...old.filter(item => !first.has(item.id) && smallest && BigInt(item.id) < BigInt(smallest))];
        nextCursor = loadedCursor.current;
      }
      loaded.current = merged; loadedCursor.current = nextCursor;
      setItems(merged); setCursor(nextCursor); setCount(result.unreadCount);
    } catch { if (alive.current && current === sequence.current) setFailed(true); }
    finally { if (alive.current && current === sequence.current) { inFlight.current = false; setBusy(false); } }
  }, [api, unreadOnly]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; sequence.current++; inFlight.current = false; }; }, []);
  useEffect(() => { void load(); }, [load, user?.id, user?.role]);
  useEffect(() => subscribe(events => { if (events.some(event => event.scope === '*' || event.scope === 'notifications')) void load(); else if (events.some(event => event.notification)) void load(null, openRef.current && !unreadOnly); }), [subscribe, load, unreadOnly]);
  useEffect(() => {
    if (!open || !cursor || busy || failed || !tail.current || !list.current) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) void load(cursor); }, { root: list.current });
    observer.observe(tail.current); return () => observer.disconnect();
  }, [open, cursor, busy, failed, load]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  const mark = async (notice?: Notice) => {
    if (mutating) return;
    setMutating(true);
    try { await api(notice ? `/admin/notifications/${notice.id}/read` : '/admin/notifications/read-all', { method: 'POST', silentSuccess: true }); await load(); }
    finally { setMutating(false); }
  };
  const navigate = async (notice: Notice) => {
    try { if (!notice.read) await mark(notice); } catch { return; }
    let path = target(notice);
    if (user && !canAccess(user.role, path)) path = notice.scope === 'room' ? '/housekeeping' : '/dashboard';
    const query = notice.bookingCode && ['/front-desk', '/reservations', '/payments'].includes(path) ? `?reservation=${encodeURIComponent(notice.bookingCode)}` : '';
    setOpen(false); go(`${path}${query}`);
  };
  return <div ref={root} className="notification-anchor">
    <button type="button" className="notification-trigger" aria-label={t(L(`Notifications (${count} unread)`, `Thông báo (${count} chưa đọc)`))} aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <Icon name="bell" size={19} />{count > 0 && <span className="notification-count">{count > 99 ? '99+' : count}</span>}
      <span className={`notification-connection ${status}`} title={t(status === 'live' ? L('Live', 'Đã kết nối') : L('Reconnecting / fallback', 'Đang kết nối lại / dự phòng'))} />
    </button>
    {open && <section className="notification-panel" aria-label={t(L('Notification center', 'Trung tâm thông báo'))}>
      <header><div><h3>{t(L('Notifications', 'Thông báo'))}</h3><small>{count} {t(L('unread', 'chưa đọc'))} · {t(status === 'live' ? L('Live', 'Đã kết nối') : L('Reconnecting', 'Đang kết nối lại'))}</small></div><Button variant="secondary" disabled={mutating || count === 0} onClick={() => void mark().catch(() => { })}>{t(L('Read all', 'Đọc tất cả'))}</Button></header>
      <div className="notification-tabs"><button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>{t(L('All', 'Tất cả'))}</button><button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>{t(L('Unread', 'Chưa đọc'))}</button></div>
      <div className="notification-list" ref={list} aria-busy={busy}>
        {items.map(notice => <button key={notice.id} type="button" className={`notification-item${notice.read ? '' : ' unread'}`} onClick={() => void navigate(notice)} disabled={mutating}>
          <span className="notification-symbol"><Icon name={notice.scope === 'room' ? 'sparkles' : notice.scope === 'payment' ? 'wallet' : 'clipboard'} size={18} /></span>
          <span className="notification-copy"><strong>{t(labels[notice.kind] ?? L('Reservation updated', 'Dữ liệu đã cập nhật'))}</strong><small>{notice.bookingCode || (notice.roomNumber ? `${t(L('Room', 'Phòng'))} ${notice.roomNumber}` : '')}</small><small>{new Date(notice.createdAt).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })}</small></span>
          {!notice.read && <span className="notification-unread" aria-label={t(L('Unread', 'Chưa đọc'))} />}
        </button>)}
        {!items.length && !busy && !failed && <p className="notification-empty">{t(L('No notifications.', 'Không có thông báo.'))}</p>}
        {busy && <p className="notification-empty" role="status">{t(L('Loading…', 'Đang tải…'))}</p>}
        {failed && <Button variant="secondary" onClick={() => void load(cursor && items.length ? cursor : null)}>{t(L('Retry', 'Thử lại'))}</Button>}
        <div ref={tail} />
      </div>
      {cursor && !busy && !failed && <Button variant="secondary" onClick={() => void load(cursor)}>{t(L('Load more', 'Tải thêm'))}</Button>}
    </section>}
  </div>;
}

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Modal, TextArea } from '../components/ui';
import { RemoteSelect } from '../components/remote-select';
import { useAdminAuth } from '../lib/admin-auth';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { useRealtime, usePeerList } from '../lib/realtime';
import { type Row, obj, pathId, str } from './business-ui';

export function AssignRoomDialog({ booking, onClose, onDone }: { booking: Row; onClose: () => void; onDone: () => void; }) {
  const { t, language } = useLocale();
  const { api } = useAdminAuth();
  const { subscribe } = useRealtime();
  const code = str(booking.code);
  const peers = usePeerList(code);
  const [room, setRoom] = useState('');
  const [reason, setReason] = useState('');
  const [valid, setValid] = useState(false);
  const [checking, setChecking] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState<string>();
  const onValidityChange = useCallback((available: boolean, pending: boolean, detail?: string) => { setValid(available); setChecking(pending); setUnavailableReason(detail); }, []);
  const [refreshKey, setRefreshKey] = useState(0);
  const [bookingChanged, setBookingChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => subscribe(events => {
    if (events.some(e => e.scope === '*' || ['room', 'booking', 'payment', 'catalog'].includes(e.scope))) {
      setValid(false);
      setChecking(true);
      setRefreshKey(n => n + 1);
    }
    if (events.some(e => e.bookingCode === code && e.scope === 'booking')) setBookingChanged(true);
  }), [subscribe, code]);
  const transfer = booking.status === 'CHECKED_IN';
  const endpoint = `/admin/front-desk/reservations/${pathId(code)}`;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current || bookingChanged || !valid || !room || reason.trim().length < 3) return;
    lock.current = true; setBusy(true);
    try {
      await api(`${endpoint}/assign-room`, { method: 'POST', body: { roomNumber: room, reason: reason.trim(), ...(str(booking.updatedAt) ? { expectedUpdatedAt: str(booking.updatedAt) } : {}) } });
      onDone();
    } catch { setValid(false); setChecking(true); setRefreshKey(n => n + 1); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Modal title={t(transfer ? L('Transfer room', 'Chuyển phòng') : L('Assign physical room', 'Gán phòng vật lý'))} onClose={() => { if (!lock.current) onClose(); }}>
    <form className="live-form" onSubmit={submit}>
      <div className="fd-assignment-summary">
        <div><small>{t(L('Current room', 'Phòng hiện tại'))}</small><strong>{str(obj(booking.room).number)}</strong></div>
        <div><small>{t(L('Room type', 'Hạng phòng'))}</small><strong>{str(obj(booking.roomType)[language === 'vi' ? 'nameVi' : 'nameEn'])}</strong></div>
      </div>
      {!!peers.length && <p className="live-change-warning">{t(L('Other staff are viewing this reservation:', 'Nhân viên khác đang xem đặt phòng:'))} {peers.map(p => p.name).join(', ')}</p>}
      {bookingChanged && <p role="alert" className="live-change-warning">{t(L('Reservation changed. Close and reopen to review the current details.', 'Đặt phòng đã thay đổi. Đóng và mở lại để kiểm tra thông tin mới.'))}</p>}
      <RemoteSelect endpoint={`${endpoint}/room-options`} refreshKey={refreshKey} disabled={busy || bookingChanged} label={t(L('Rooms of this type', 'Phòng cùng hạng'))} value={room} onChange={e => { if (busy || room === e.target.value) return; setValid(false); setUnavailableReason(undefined); setRoom(e.target.value); }} onValidityChange={onValidityChange} />
      <p className="field-help">{t(L('Unavailable rooms are shown with their reasons and cannot be selected.', 'Phòng chưa đủ điều kiện vẫn hiển thị lý do và không thể chọn.'))}</p>
      {!!room && !valid && <p className={unavailableReason && !checking ? 'live-change-warning' : 'field-help'} role="status">{!checking && unavailableReason ? unavailableReason : t(checking ? L('Checking selected room availability…', 'Đang kiểm tra phòng đã chọn…') : L('The selected room could not be verified. Select another room or retry.', 'Không thể xác nhận phòng đã chọn còn khả dụng. Chọn phòng khác hoặc thử lại.'))}</p>}
      <TextArea label={t(L('Reason', 'Lý do'))} value={reason} maxLength={300} required disabled={busy} onChange={e => setReason(e.target.value)} />
      {transfer && <p className="field-help">{t(L('The old room becomes Dirty after a successful transfer. An overdue stay must be extended or checked out first.', 'Phòng cũ chuyển sang cần dọn sau khi chuyển phòng thành công. Khách quá hạn cần gia hạn hoặc trả phòng trước.'))}</p>}
      <div className="live-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>{t(L('Cancel', 'Hủy'))}</Button>
        <Button type="submit" disabled={busy || bookingChanged || !valid || !room || reason.trim().length < 3}>{t(busy ? L('Processing…', 'Đang xử lý…') : L('Confirm', 'Xác nhận'))}</Button>
      </div>
    </form>
  </Modal>;
}

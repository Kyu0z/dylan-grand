import { ApiError } from '../lib/api-client';
import { translateApiMessage } from '../lib/api-messages';
import { useBookingStale, usePeerList } from '../lib/realtime';
import { useRef, useState } from 'react';
import { Badge, Button, Icon, Modal, TextInput } from '../components/ui';
import { Skeleton } from '../components/skeleton';
import { useAdminAuth } from '../lib/admin-auth';
import { useLocale } from '../lib/locale';
import { L } from '../lib/domain';
import { validPickerValue } from '../lib/date-picker';
import { Cash, date, displayDate, obj, pathId, plusDays, str, today, type Row } from './business-ui';

type ExtensionQuote = {
  quoteKey: string;
  currentCheckOut: string;
  newCheckOut: string;
  additionalNights: number;
  rateLines: { date: string; amountVnd: number; source?: string; }[];
  additionalVnd: number;
  currentTotalVnd: number;
  newTotalVnd: number;
  paidVnd: number;
  balanceVnd: number;
};

export function ExtendStayDialog({ booking, onClose, onDone }: {
  booking: Row;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, language } = useLocale();
  const { api } = useAdminAuth();
  const currentDate = date(booking.checkOut);
  const minimum = plusDays(currentDate > today() ? currentDate : today(), 1);
  const maximum = plusDays(date(booking.checkIn), 30);
  const [newDate, setNewDate] = useState(minimum);
  const [agreed, setAgreed] = useState(false);
  const liveRevision = useBookingStale(str(booking.code), str(obj(booking.room).number), true);
  const peers = usePeerList(str(booking.code));
  const [quoteRevision, setQuoteRevision] = useState(-1);
  const [quote, setQuote] = useState<ExtensionQuote | null>(null);
  const [busy, setBusy] = useState<'quote' | 'confirm' | null>(null);
  const [failed, setFailed] = useState<ApiError | null>(null);
  const lock = useRef(false);
  const base = `/admin/front-desk/reservations/${pathId(booking.code)}`;
  const valid = validPickerValue(newDate, false) && newDate >= minimum && newDate <= maximum;
  const preview = async () => {
    if (!valid || lock.current) return;
    lock.current = true;
    setBusy('quote');
    setQuote(null);
    setAgreed(false);
    setFailed(null);
    try {
      const result = await api<ExtensionQuote>(`${base}/extend/quote`, { method: 'POST', body: { checkOut: newDate }, silentSuccess: true });
      setQuote(result);
      setQuoteRevision(liveRevision);
    } catch (error) {
      setFailed(error instanceof ApiError ? error : new ApiError(0, ['Unable to connect. Please try again.']));
    } finally {
      lock.current = false;
      setBusy(null);
    }
  };
  const confirm = async () => {
    if (!agreed || !quote || quoteRevision !== liveRevision || quote.newCheckOut !== newDate || !valid || lock.current) return;
    lock.current = true;
    setBusy('confirm');
    setFailed(null);
    try {
      await api(`${base}/extend`, { method: 'POST', body: { checkOut: newDate, expectedQuoteKey: quote.quoteKey, guestAgreed: agreed } });
      onDone();
    } catch (error) {
      // Price, booking, payments or availability may have changed. Never confirm an old quote again.
      setQuote(null);
      setFailed(error instanceof ApiError ? error : new ApiError(0, ['Unable to connect. Please try again.']));
    } finally {
      lock.current = false;
      setBusy(null);
    }
  };
  const roomType = obj(booking.roomType);
  return <Modal title={t(L('Extend stay', 'Gia hạn lưu trú'))} width="lg" onClose={() => { if (!lock.current) onClose(); }} footer={<>
    <Button variant="secondary" disabled={Boolean(busy)} onClick={onClose}>{t(L('Cancel', 'Hủy'))}</Button>
    <Button disabled={!agreed || !quote || quoteRevision !== liveRevision || !valid || Boolean(busy) || quote.newCheckOut !== newDate} onClick={() => void confirm()}>{t(busy === 'confirm' ? L('Confirming…', 'Đang xác nhận…') : L('Confirm extension', 'Xác nhận gia hạn'))}</Button>
  </>}>
    <div className="fd-extension">
      {!!peers.length && <p className="live-change-warning">{t(L('Other staff are viewing or editing this reservation.', 'Nhân viên khác đang xem hoặc thao tác trên đặt phòng này.'))} {peers.map(peer => peer.name).join(', ')}</p>}
      <div className="fd-detail-heading"><div><strong>{str(obj(booking.guest).name)}</strong><small>{str(booking.code)} · {str(roomType[language === 'vi' ? 'nameVi' : 'nameEn']) || str(roomType.code)} · {t(L('Room', 'Phòng'))} {str(obj(booking.room).number)}</small></div></div>
      <p>{t(L('Rate plan', 'Gói giá'))}: {t(booking.ratePlan === 'NON_REFUNDABLE' ? L('Non-refundable', 'Không hoàn tiền') : L('Flexible', 'Linh hoạt'))}</p>
      <div className="fd-extension-dates">
        <TextInput label={t(L('Current check-out', 'Ngày trả phòng hiện tại'))} type="text" value={displayDate(currentDate)} readOnly />
        {minimum <= maximum && <TextInput label={t(L('New check-out', 'Ngày trả phòng mới'))} type="date" value={newDate} min={minimum} max={maximum} disabled={Boolean(busy)} onChange={event => { setNewDate(event.target.value); setQuote(null); setAgreed(false); setFailed(null); }} />}
      </div>
      {minimum > maximum ? <p role="alert" className="fd-warning">{t(L('No extension is available within the 30-night stay limit.', 'Không thể gia hạn trong giới hạn 30 đêm lưu trú.'))}</p> : <div className="fd-quote-tools"><p>{t(L('Check room availability and review the additional nightly rates before confirming.', 'Kiểm tra phòng trống và xem giá từng đêm bổ sung trước khi xác nhận.'))}</p><Button icon="search" variant="secondary" disabled={!valid || Boolean(busy)} onClick={() => void preview()}>{t(busy === 'quote' ? L('Checking…', 'Đang kiểm tra…') : L('Get quote', 'Xem báo giá'))}</Button></div>}
      {busy === 'quote' && <div className="fd-quote-skeleton" role="status" aria-busy="true"><Skeleton width="65%" /><Skeleton /><Skeleton width="80%" /><Skeleton className="skeleton-value" /></div>}
      {failed && <ExtensionError error={failed} roomNumber={str(obj(booking.room).number)} />}
      {quote && quoteRevision !== liveRevision && <p className="live-change-warning" role="alert">{t(L('Reservation or room availability changed. Request a fresh quote.', 'Đặt phòng hoặc tình trạng phòng đã thay đổi. Vui lòng lấy báo giá mới.'))}</p>}
      {quote && quoteRevision === liveRevision && <div className="fd-quote" aria-live="polite">
        <Badge tone="success">{t(L('Room available at quote time', 'Phòng còn trống tại thời điểm báo giá'))}</Badge>
        <h3>{t(L('Additional nightly rates', 'Giá từng đêm bổ sung'))}</h3>
        <div className="fd-quote-rates">{quote.rateLines.map(line => <div key={line.date}><span>{displayDate(line.date)} · {t(line.source === 'SPECIAL' ? L('Special rate', 'Giá đặc biệt') : line.source === 'WEEKEND' ? L('Weekend rate', 'Giá cuối tuần') : L('Base rate', 'Giá cơ bản'))}</span><strong><Cash value={line.amountVnd} /></strong></div>)}</div>
        <div className="fd-quote-totals">
          <div><span>{t(L('Additional nights', 'Số đêm gia hạn'))}</span><strong>{quote.additionalNights}</strong></div>
          <div><span>{t(L('Current reservation total', 'Tổng đặt phòng hiện tại'))}</span><strong><Cash value={quote.currentTotalVnd} /></strong></div>
          <div><span>{t(L('Additional charges', 'Tiền gia hạn'))}</span><strong><Cash value={quote.additionalVnd} /></strong></div>
          <div><span>{t(L('New reservation total', 'Tổng đặt phòng mới'))}</span><strong><Cash value={quote.newTotalVnd} /></strong></div>
          <div><span>{t(L('Already paid (net)', 'Đã thu ròng'))}</span><strong><Cash value={quote.paidVnd} /></strong></div>
        </div>
        <div className="fd-quote-balance"><Icon name="wallet" size={22} /><div><span>{t(quote.balanceVnd < 0 ? L('Credit balance', 'Số tiền thu thừa') : L('Updated outstanding balance', 'Công nợ sau gia hạn'))}</span><strong><Cash value={Math.abs(quote.balanceVnd)} /></strong><small>{t(booking.status === 'CHECKED_IN' ? L('Settle the folio by check-out.', 'Tất toán công nợ khi trả phòng.') : L('Follow the reservation payment terms.', 'Áp dụng điều kiện thanh toán của đặt phòng.'))}</small></div></div>
        <div className="fd-quote-totals"><div><span>{t(L('Required payment now', 'Bắt buộc thu ngay'))}</span><strong><Cash value={0} /></strong></div></div>
        <label className="fd-guest-agree"><input type="checkbox" checked={agreed} disabled={Boolean(busy)} onChange={event => setAgreed(event.target.checked)} />{t(L('The guest has accepted these additional charges.', 'Khách đã đồng ý với chi phí bổ sung.'))}</label>
        <p className="field-help">{t(L('The server rechecks the room, rates and folio on confirmation. No payment is recorded by extending the stay.', 'Máy chủ kiểm tra lại phòng, giá và công nợ khi xác nhận. Gia hạn không tự ghi nhận thu tiền.'))}</p>
      </div>}
    </div>
  </Modal>;
}

function ExtensionError({ error, roomNumber }: { error: ApiError; roomNumber: string; }) {
  const { t, language } = useLocale();
  const details = obj(error.details);
  const conflict = error.code === 'EXTENSION_ROOM_CONFLICT';
  const nights = Array.isArray(details.conflictNights) ? details.conflictNights.map(obj) : [];
  const reasonLabel = (reason: unknown) => t(reason === 'BOOKING' ? L('Overlapping reservation', 'Trùng lịch đặt phòng') : reason === 'MAINTENANCE' ? L('Maintenance', 'Bảo trì') : L('Room unavailable', 'Phòng ngừng mở bán hoặc không khả dụng'));
  return <section className="reservation-conflict" role="alert">
    <h3><Icon name={conflict ? 'calendar' : 'info'} />{t(conflict ? L('Extension availability conflict', 'Xung đột lịch gia hạn') : L('Unable to extend stay', 'Không thể gia hạn lưu trú'))}</h3>
    <p>{conflict ? t(L(`Room ${str(details.roomNumber) || roomNumber} is not available for the requested extension.`, `Phòng ${str(details.roomNumber) || roomNumber} không khả dụng trong thời gian gia hạn đã chọn.`)) : error.messages.map(message => translateApiMessage(message, language, x => x)).join(' · ')}</p>
    {conflict && <>
      {nights.length > 0 && <div className="reservation-conflict-nights"><strong>{t(L('Conflicting nights', 'Các đêm xung đột'))}</strong>{nights.map(night => <div key={str(night.date)}><span>{displayDate(night.date)}</span><span>{Array.isArray(night.reasons) ? night.reasons.map(reasonLabel).join(' · ') : '—'}</span></div>)}</div>}
      <div className="reservation-conflict-limit"><span>{t(L('Latest available check-out', 'Ngày trả phòng muộn nhất khả dụng'))}</span><strong>{details.latestCheckOut ? displayDate(details.latestCheckOut) : t(L('No additional stay available', 'Không thể gia hạn thêm'))}</strong></div>
      <p>{t(L('Choose a different check-out date and request a new quote.', 'Vui lòng điều chỉnh ngày trả phòng và lấy báo giá mới.'))}</p>
    </>}
  </section>;
}

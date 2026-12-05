import { GuestContact } from '../components/guest-contact';
import { FrontDeskIcon, checkoutDeadline, isDepartureOverdue } from './front-desk-visuals';
import { useBookingStale, usePeerList } from '../lib/realtime';
import { useRef, useState, type ReactNode } from 'react';
import { Badge, Button, Modal, TextArea } from '../components/ui';
import { useAdminAuth } from '../lib/admin-auth';
import { useLocale } from '../lib/locale';
import { L, type Localized } from '../lib/domain';
import { displayPickerValue, hotelNow } from '../lib/date-picker';
import { Cash, StatusValue, date, displayDate, num, obj, pathId, rows, str, type Row } from './business-ui';

export type FrontDeskTab = 'arrivals' | 'upcoming' | 'inHouse' | 'departures';
const plan = (r: Row) => r.ratePlan === 'NON_REFUNDABLE' ? L('Non-refundable', 'Không hoàn tiền') : L('Flexible', 'Linh hoạt');
const stamp = (value: unknown) => {
  const instant = new Date(str(value));
  return Number.isFinite(instant.valueOf()) ? displayPickerValue(hotelNow(instant), true) : '—';
};
function initialChoice(r: Row): 'FULL' | 'DEPOSIT' | 'UNKNOWN' {
  const policy = obj(r.paymentPolicySnapshot);
  if (policy.paymentChoice === 'FULL' || policy.paymentChoice === 'DEPOSIT') return policy.paymentChoice;
  if (r.ratePlan === 'NON_REFUNDABLE') return 'FULL';
  if (num(policy.payNowVnd) > num(policy.requiredDepositVnd)) return 'FULL';
  if (num(policy.payNowVnd) > 0 && num(policy.payNowVnd) === num(policy.requiredDepositVnd)) return 'DEPOSIT';
  return 'UNKNOWN';
}
const choiceText = (r: Row) => initialChoice(r) === 'FULL' ? L('Full payment', 'Thanh toán toàn bộ') : initialChoice(r) === 'DEPOSIT' ? L('First-night deposit', 'Cọc đêm đầu') : L('Not recorded', 'Chưa ghi nhận');
function overdue(r: Row, clock: number) {
  const cutoff = Date.parse(str(obj(r.arrival).noShowEligibleAt));
  return Math.max(0, Math.floor((clock - cutoff) / 60_000)) || 0;
}
const overdueText = (minutes: number, vi: boolean) => `${Math.floor(minutes / 1440) ? `${Math.floor(minutes / 1440)}${vi ? ' ngày ' : 'd '}` : ''}${Math.floor(minutes % 1440 / 60)}${vi ? ' giờ ' : 'h '}${minutes % 60}${vi ? ' phút' : 'm'}`;
function paymentStatus(r: Row) {
  return num(r.balanceVnd) < 0 ? 'REFUND_PENDING' : num(r.paidVnd) <= 0 ? 'UNPAID' : num(r.balanceVnd) === 0 ? 'PAID' : 'PARTIALLY_PAID';
}
export function FrontDeskGuest({ booking: r, active, tab, clock, onSelect }: { booking: Row; active: boolean; tab: FrontDeskTab; clock: number; onSelect: () => void; }) {
  const { t, language } = useLocale();
  const state = obj(r.arrival);
  const confirmed = r.status === 'CONFIRMED';
  const expired = confirmed && state.canNoShow === true;
  const lateCheckout = tab === 'departures' && isDepartureOverdue(r, clock);
  const checkoutAt = checkoutDeadline(r);
  const exception = confirmed && state.paymentReviewRequired === true;
  const notReady = confirmed && obj(r.room).cleaningStatus !== 'INSPECTED';
  return <button type="button" className={`fd-guest-card${expired ? ' fd-expired' : lateCheckout ? ' fd-overdue' : ''}`} aria-pressed={active} onClick={onSelect}>
    <div className="fd-guest-top"><strong>{str(obj(r.guest).name)}</strong><span>{t(L('Room', 'Phòng'))} {str(obj(r.room).number)}</span></div>
    <small className="fd-reference">{str(r.code)}</small>
    <div className="fd-guest-top"><span>{displayDate(tab === 'departures' || tab === 'inHouse' ? r.checkOut : r.checkIn)}</span><Badge tone={expired || lateCheckout ? 'danger' : exception || notReady ? 'warning' : 'success'}>{expired ? t(L('Awaiting no-show', 'Chờ không đến')) : lateCheckout ? t(L('Overdue check-out', 'Quá hạn trả phòng')) : exception ? t(L('Payment exception', 'Ngoại lệ thanh toán')) : notReady ? t(L('Room not ready', 'Phòng chưa sẵn sàng')) : <StatusValue value={r.status} />}</Badge></div>
    <small>{t(plan(r))} · {t(choiceText(r))}{confirmed && r.expectedArrivalAt ? ` · ${t(L('Arrival arranged', 'Đã hẹn giờ đến'))}` : ''}</small>
    {lateCheckout && <small className="fd-danger fd-overdue-time"><FrontDeskIcon name="overdue" size={14} />{t(L('Overdue by', 'Quá hạn'))} {overdueText(Math.floor((clock - checkoutAt) / 60_000), language === 'vi')}</small>}
    {expired && <small className="fd-danger fd-overdue-time"><FrontDeskIcon name="hold-expired" size={14} />{t(L('Overdue by', 'Quá hạn'))} {overdueText(overdue(r, clock), language === 'vi')}</small>}
  </button>;
}
function Group({ title, icon, children, className = '' }: { title: ReactNode; icon: string; children: ReactNode; className?: string; }) {
  return <section className={`fd-info-group ${className}`}><h3><FrontDeskIcon name={icon} size={17} />{title}</h3><div className="fd-info-body">{children}</div></section>;
}
function Field({ label, children, wide = false }: { label: ReactNode; children: ReactNode; wide?: boolean; }) {
  return <div className={`fd-info-field${wide ? ' fd-wide' : ''}`}><span>{label}</span><strong>{children}</strong></div>;
}
const operations: Record<string, Localized> = {
  CHANGE_ROOM: L('Room transfer', 'Chuyển phòng'), CHECK_IN: L('Check-in', 'Nhận phòng'), CHECK_OUT: L('Check-out', 'Trả phòng'), EXTEND_STAY: L('Stay extension', 'Gia hạn lưu trú'), MARK_NO_SHOW: L('No-show recorded', 'Xác nhận không đến'), EXPECTED_LATE_ARRIVAL: L('Arrival time agreed', 'Thống nhất giờ đến'), ARRIVAL_CONTACT_RECORDED: L('Arrival contact recorded', 'Ghi nhận liên hệ'), RECORD_MANUAL_PAYMENT: L('Payment recorded', 'Ghi nhận thu tiền'), FOLIO_ADJUSTMENT: L('Folio adjustment', 'Điều chỉnh công nợ'), CONFIRM_BOOKING: L('Reservation confirmed', 'Xác nhận đặt phòng'), CANCEL_BOOKING: L('Reservation cancelled', 'Hủy đặt phòng'), HOTEL_CANCEL_BOOKING: L('Hotel cancellation', 'Khách sạn hủy'),
};
export function FrontDeskDetail({ booking: r, tab, clock, actionsDisabled = false, onAction }: { booking: Row; tab: FrontDeskTab; clock: number; actionsDisabled?: boolean; onAction: (operation: string) => void; }) {
  const { t, language } = useLocale();
  const vi = language === 'vi';
  const tr = (en: string, vn: string) => t(L(en, vn));
  const state = obj(r.arrival), policy = obj(r.paymentPolicySnapshot);
  const confirmed = r.status === 'CONFIRMED', inHouse = r.status === 'CHECKED_IN';
  const expired = confirmed && state.expired === true;
  const noShow = confirmed && state.canNoShow === true;
  const exception = confirmed && state.paymentReviewRequired === true;
  const pending = rows(r.services).filter(s => s.status === 'REQUESTED');
  const services = rows(r.services).filter(s => s.status !== 'CANCELLED');
  const activity = rows(r.activity);
  const extensions = rows(r.extensions ?? activity.filter(log => log.operation === 'EXTEND_STAY'));
  const adjustments = rows(r.adjustments);
  const extensionTotal = extensions.reduce((sum, log) => sum + num(obj(log.detail).extraTotalVnd), 0);
  const originalRoom = num(r.roomTotalVnd) - num(r.discountVnd) - extensionTotal;
  const serviceTotal = services.reduce((sum, service) => sum + num(service.totalVnd), 0);
  const adjustmentTotal = adjustments.reduce((sum, adjustment) => sum + num(adjustment.amountVnd), 0);
  const itemizedTotal = originalRoom + extensionTotal + serviceTotal + adjustmentTotal;
  const balance = num(r.balanceVnd);
  const canCheckIn = state.canCheckIn === true && r.roomReady === true;
  const canCheckOut = inHouse && balance === 0 && !pending.length;
  const checkoutAt = checkoutDeadline(r);
  const transferOverdue = isDepartureOverdue(r, clock);
  const lateCheckout = tab === 'departures' && transferOverdue;
  const action = (operation: string, label: Localized, variant: 'primary' | 'secondary' | 'danger' = 'secondary', disabled = false) => <Button className={`fd-action fd-action-${operation}`} variant={variant} disabled={disabled || actionsDisabled} onClick={() => onAction(operation)}><span className="fd-action-label"><span className="fd-action-icon"><FrontDeskIcon name={operation} size={16} /></span>{t(label)}</span></Button>;
  const folio = `/payments?reservation=${encodeURIComponent(str(r.code))}`;
  const checkout = action('check-out', L('Check out', 'Trả phòng'), 'primary', !canCheckOut);
  const choice = initialChoice(r);
  const initialTotal = num(policy.initialTotalVnd) || (inHouse ? 0 : num(r.totalVnd));
  const initialPaid = num(policy.payNowVnd);
  const expectedInitial = initialPaid || num(r.paidVnd);
  return <div className="fd-detail-stack">
    <div className="fd-detail-heading"><div><small>{tr('SELECTED RESERVATION', 'ĐẶT PHÒNG ĐANG CHỌN')}</small><h2>{str(obj(r.guest).name)}</h2><GuestContact phone={obj(r.guest).phone} email={obj(r.guest).email} /><p>{str(r.code)} · {tr('Room', 'Phòng')} {str(obj(r.room).number)} · {str(obj(r.roomType)[vi ? 'nameVi' : 'nameEn'])}</p><p className="fd-accent">{t(plan(r))} · {t(choiceText(r))}</p></div>
      <div className="fd-primary-action">{expired && noShow ? action('no-show', L('Mark no-show', 'Xác nhận không đến'), 'danger') : expired ? null : confirmed && tab === 'arrivals' ? action('check-in', L('Check in', 'Nhận phòng'), 'primary', !canCheckIn) : confirmed ? action('arrival', L('Arrival update', 'Cập nhật giờ đến'), 'primary') : inHouse && tab === 'departures' ? checkout : inHouse ? action('extend', L('Extend stay', 'Gia hạn lưu trú'), 'primary') : null}</div>
    </div>
    {!expired && <div className="fd-secondary-actions">
      {(confirmed || inHouse) && action('assign', L('Assign / transfer', 'Gán / chuyển phòng'), 'secondary', transferOverdue)}
      {transferOverdue && <span className="field-help">{tr('Extend the stay or check out before transferring.', 'Gia hạn hoặc trả phòng trước khi chuyển phòng.')}</span>}
      {confirmed && tab === 'arrivals' && action('arrival', L('Arrival update', 'Cập nhật giờ đến'))}
      {noShow && action('no-show', L('Mark no-show', 'Xác nhận không đến'), 'danger')}
      {inHouse && tab === 'departures' && action('extend', L('Extend stay', 'Gia hạn lưu trú'))}
      {inHouse && tab === 'inHouse' && checkout}
      {inHouse && <a className="btn btn-secondary fd-action fd-action-folio" href={folio}><span className="fd-action-label"><span className="fd-action-icon"><FrontDeskIcon name="folio" size={16} /></span>{tr('Folio & services', 'Công nợ & dịch vụ')}</span></a>}
    </div>}
    {lateCheckout && <div className="fd-notice danger fd-checkout-overdue" role="alert"><FrontDeskIcon name="overdue" size={22} /><div><strong>{tr('Check-out overdue', 'Đã quá hạn trả phòng')}</strong><p>{tr('Scheduled check-out', 'Giờ trả phòng dự kiến')}: {stamp(new Date(checkoutAt).toISOString())} · {tr('Overdue by', 'Quá hạn')} {overdueText(Math.floor((clock - checkoutAt) / 60_000), vi)}</p><p>{tr('Contact the guest, settle the folio and confirm check-out, or extend the stay if agreed. The room remains occupied until the guest is checked out.', 'Liên hệ khách, quyết toán công nợ và xác nhận trả phòng, hoặc gia hạn nếu đã thống nhất. Phòng vẫn đang có khách cho đến khi lễ tân xác nhận trả phòng.')}</p></div></div>}
    {exception ? <div className="fd-notice warning" role="alert"><FrontDeskIcon name="warning" /><div><strong>{tr('Payment exception — review required', 'Ngoại lệ thanh toán — cần đối soát')}</strong><p>{tr('Confirmed reservations normally have the initial payment verified. Review this abnormal record in Payments before proceeding.', 'Đặt phòng đã xác nhận thông thường phải có thanh toán ban đầu hợp lệ. Kiểm tra dữ liệu bất thường tại Thanh toán trước khi xử lý.')}</p><a href={folio}>{tr('View payment record', 'Xem giao dịch')}</a></div></div> : expired ? <div className="fd-notice danger" role="alert"><FrontDeskIcon name="hold-expired" /><div><strong>{tr('Guaranteed hold expired', 'Đã hết hạn giữ phòng')}</strong><p>{tr('Overdue by', 'Quá hạn')} {overdueText(overdue(r, clock), vi)} · {tr('Release inventory by confirming no-show.', 'Xác nhận không đến để giải phóng phòng.')}</p></div></div> : confirmed && tab === 'arrivals' && !canCheckIn ? <div className="fd-notice warning"><FrontDeskIcon name="warning" /><span>{state.canCheckIn === true ? tr('Room is not ready: check housekeeping, occupancy or maintenance.', 'Phòng chưa sẵn sàng: kiểm tra vệ sinh, khách đang ở hoặc bảo trì.') : num(state.requiredVnd) > num(r.paidVnd) ? tr('Accepted prepayment requirement is not met.', 'Chưa đáp ứng khoản thanh toán theo điều khoản đã chấp nhận.') : tr('Check-in is not available at this time.', 'Chưa thể nhận phòng tại thời điểm này.')}</span></div> : inHouse && !canCheckOut ? <div className="fd-notice warning"><FrontDeskIcon name="payment" /><span>{balance !== 0 ? tr('Settle the outstanding folio or eligible credit before check-out.', 'Quyết toán công nợ hoặc khoản thu thừa đủ điều kiện trước khi trả phòng.') : ''} {pending.length > 0 ? tr('Resolve requested services before check-out.', 'Hoàn tất dịch vụ đang chờ trước khi trả phòng.') : ''}</span></div> : null}
    <div className="fd-info-grid">
      <Group title={tr('Reservation & guest', 'Đặt phòng & khách')} icon="reservation"><Field label={tr('Reference', 'Mã đặt phòng')} wide>{str(r.code)}</Field><Field label={tr('Guest', 'Khách')}>{str(obj(r.guest).name)}</Field><Field label={tr('Status', 'Trạng thái')}><StatusValue value={r.status} /></Field><Field label={tr('Room type', 'Hạng phòng')}>{str(obj(r.roomType)[vi ? 'nameVi' : 'nameEn'])}</Field><Field label={tr('Room', 'Phòng')}>{str(obj(r.room).number)}</Field><Field label={tr('Rate plan', 'Gói giá')}>{t(plan(r))}</Field><Field label={tr('Payment option', 'Hình thức thanh toán')}>{t(choiceText(r))}</Field></Group>
      <Group title={tr('Stay details', 'Thông tin lưu trú')} icon="stay"><Field label={tr('Check-in', 'Nhận phòng')}>{policy.checkInAt ? stamp(policy.checkInAt) : displayDate(r.checkIn)}</Field><Field label={tr('Check-out', 'Trả phòng')}>{policy.checkOutAt ? stamp(policy.checkOutAt) : displayDate(r.checkOut)}</Field><Field label={tr('Nights', 'Số đêm')}>{Math.round((Date.parse(str(r.checkOut)) - Date.parse(str(r.checkIn))) / 86400000)}</Field><Field label={tr('Room condition', 'Tình trạng phòng')}><StatusValue value={obj(r.room).cleaningStatus} /></Field>{Boolean(r.specialRequests) && <Field label={tr('Special requests', 'Yêu cầu đặc biệt')} wide>{str(r.specialRequests)}</Field>}</Group>
      {confirmed && <Group title={tr('Arrival & contact', 'Giờ đến & liên hệ')} icon="contact"><Field label={tr('Room held until', 'Giữ phòng đến')}>{exception ? tr('Payment review required', 'Cần kiểm tra thanh toán') : stamp(state.holdUntil)}</Field><Field label={tr('Expected arrival', 'Dự kiến đến')}>{stamp(r.expectedArrivalAt)}</Field>{state.modern !== true && <Field label={tr('No-show eligible at', 'Hạn xác nhận không đến')} wide>{stamp(state.noShowEligibleAt)}</Field>}<Field label={tr('Contact note', 'Ghi chú liên hệ')} wide>{str(r.lateArrivalNote) || '—'}</Field><Field label={tr('Online cancellation', 'Hủy trực tuyến')} wide>{r.canCancel === false ? tr('Unavailable', 'Không khả dụng') : tr('Available', 'Khả dụng')}</Field></Group>}
      {inHouse && <Group title={tr('Arrival history', 'Thông tin giờ đến trước đây')} icon="history" className="fd-arrival-history"><Field label={tr('Expected arrival', 'Dự kiến đến')}>{stamp(r.expectedArrivalAt)}</Field><Field label={tr('Actual check-in', 'Giờ nhận phòng thực tế')}>{stamp(r.checkedInAt)}</Field><Field label={tr('Original arrival deadline', 'Hạn đến ban đầu')} wide>{stamp(r.noShowDeadlineAt)}</Field><Field label={tr('Contact note', 'Ghi chú liên hệ')} wide>{str(r.lateArrivalNote) || '—'}</Field></Group>}
      <Group title={tr('Payment summary', 'Tổng hợp thanh toán')} icon="payment" className={inHouse ? 'fd-stay-payment' : ''}><Field label={tr('Total', 'Tổng tiền')}><Cash value={r.totalVnd} /></Field><Field label={tr('Paid (net)', 'Đã thu ròng')}><Cash value={r.paidVnd} /></Field><Field label={tr('Payment', 'Thanh toán')}><StatusValue value={paymentStatus(r)} /></Field><Field label={tr('Balance', 'Số dư')}><Cash value={balance} /></Field>
        <div className="fd-payment-option fd-wide"><div><FrontDeskIcon name={exception ? 'warning' : 'payment'} /><strong>{t(choiceText(r))}</strong></div><small>{tr('Original payment option', 'Hình thức thanh toán ban đầu')}</small>{choice !== 'UNKNOWN' && initialTotal > 0 && <><strong><Cash value={confirmed ? Math.min(num(r.paidVnd), initialTotal) : expectedInitial} /> <small>/ <Cash value={initialTotal} /></small></strong><div className="fd-payment-progress"><span style={{ width: `${initialTotal ? Math.max(0, Math.min(100, (confirmed ? num(r.paidVnd) : expectedInitial) / initialTotal * 100)) : 0}%` }} /></div></>}<small>{exception ? tr('Payment review required', 'Cần kiểm tra thanh toán') : inHouse ? tr('Initial payment option retained; additional charges are shown below.', 'Giữ hình thức thanh toán ban đầu; chi phí bổ sung hiển thị bên dưới.') : choice === 'FULL' ? tr('Full stay guaranteed', 'Giữ toàn bộ kỳ lưu trú') : choice === 'DEPOSIT' ? tr('First-night deposit', 'Cọc đêm đầu') : tr('Original payment option not recorded', 'Chưa có hình thức thanh toán ban đầu')}</small></div>
        {inHouse && <><Field label={tr('Balance due', 'Thu số dư')}>{balance === 0 ? tr('Settled', 'Đã quyết toán') : balance < 0 ? tr('Review credit', 'Đối soát thu thừa') : tr('At check-out', 'Khi trả phòng')}</Field><Field label={tr('Pending services', 'Dịch vụ chờ xử lý')}>{pending.length}</Field></>}
      </Group>
      {inHouse && <Group title={tr('Stay charge breakdown', 'Chi tiết chi phí lưu trú')} icon="charges"><div className="fd-charge-list fd-wide"><div><span>{tr('Original room charge after discounts', 'Tiền phòng ban đầu sau giảm giá')}</span><strong><Cash value={originalRoom} /></strong></div>{extensions.map(log => <div key={str(log.id)}><span>{tr('Stay extension', 'Gia hạn lưu trú')}<small>{displayDate(obj(log.detail).oldCheckOut)} → {displayDate(obj(log.detail).newCheckOut)}</small></span><strong><Cash value={obj(log.detail).extraTotalVnd} /></strong></div>)}{services.map(service => <div key={str(service.id)}><span>{str(obj(service.service)[vi ? 'nameVi' : 'nameEn']) || str(obj(service.service).name) || tr('Service', 'Dịch vụ')} × {num(service.quantity)}<small><StatusValue value={service.status} /></small></span><strong><Cash value={service.totalVnd} /></strong></div>)}{adjustments.map(adjustment => <div key={str(adjustment.id)}><span>{tr('Folio adjustment', 'Điều chỉnh công nợ')}<small>{str(adjustment.reason)}</small></span><strong><Cash value={adjustment.amountVnd} /></strong></div>)}<div><span>{tr('Additional charges & adjustments', 'Tổng phát sinh và điều chỉnh')}</span><strong><Cash value={extensionTotal + serviceTotal + adjustmentTotal} /></strong></div><div><span>{tr('Total folio', 'Tổng nghĩa vụ thanh toán')}</span><strong><Cash value={r.totalVnd} /></strong></div>{itemizedTotal !== num(r.totalVnd) && <p className="fd-danger">{tr('Historical charge breakdown differs from the folio; review in Payments.', 'Chi tiết lịch sử chưa khớp Folio; kiểm tra tại Thanh toán.')}</p>}<div><span>{tr('Paid (net)', 'Đã thu ròng')}</span><strong><Cash value={r.paidVnd} /></strong></div><div className="fd-quote-balance"><span>{balance < 0 ? tr('Eligible credit to review', 'Khoản thu thừa cần đối soát') : tr('Remaining balance', 'Còn phải thu')}</span><strong><Cash value={Math.abs(balance)} /></strong></div></div></Group>}
    </div>

    <details className="fd-history"><summary><span className="fd-history-chevron"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg></span><span className="fd-history-label"><FrontDeskIcon name="activity" size={16} /><span>{tr('Activity log', 'Nhật ký thao tác')}</span><span className="fd-history-count">({activity.length}{activity.length === 100 ? '+' : ''})</span></span></summary><div className="fd-history-body">{activity.length ? activity.map(log => <article key={str(log.id)}><strong>{t(operations[str(log.operation)] ?? L('Reservation activity', 'Thao tác đặt phòng'))}</strong><small>{stamp(log.createdAt)} · {str(obj(log.actor).fullName) || (log.actorId ? tr('Recorded actor', 'Người thực hiện đã ghi nhận') : tr('System', 'Hệ thống'))}</small>{Boolean(obj(log.detail).reason) && <p>{str(obj(log.detail).reason)}</p>}{log.operation === 'EXTEND_STAY' && <p>{displayDate(obj(log.detail).oldCheckOut)} → {displayDate(obj(log.detail).newCheckOut)} · <Cash value={obj(log.detail).extraTotalVnd} /></p>}{log.operation === 'MARK_NO_SHOW' && <p>{tr('Charge', 'Khoản giữ lại')}: <Cash value={obj(log.detail).feeVnd} /></p>}{log.operation === 'CHANGE_ROOM' && <p>{str(obj(log.detail).from)} → {str(obj(log.detail).to)}</p>}</article>) : <p>{tr('No recorded activity.', 'Chưa có thao tác ghi nhận.')}</p>}</div></details>
  </div>;
}

export function NoShowDialog({ booking, onClose, onDone }: { booking: Row; onClose: () => void; onDone: () => void; }) {
  const { t } = useLocale();
  const { api } = useAdminAuth();
  const [reason, setReason] = useState('');
  const peers = usePeerList(str(booking.code));
  const changed = useBookingStale(str(booking.code), str(obj(booking.room).number)) > 0;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const charge = num(booking.noShowChargeVnd), paid = num(booking.paidVnd);
  const confirm = async () => {
    if (lock.current || failed || changed || reason.trim().length < 3) return;
    lock.current = true;
    setBusy(true);
    try {
      await api(`/admin/front-desk/reservations/${pathId(booking.code)}/no-show`, { method: 'POST', body: { reason: reason.trim(), expectedChargeVnd: charge, expectedPaidVnd: paid } });
      onDone();
    } catch { setFailed(true); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Modal title={t(L('Confirm no-show', 'Xác nhận không đến'))} onClose={() => { if (!lock.current) onClose(); }} footer={<>
    <Button variant="secondary" disabled={busy} onClick={failed || changed ? onDone : onClose}>{t(failed || changed ? L('Refresh reservation', 'Tải lại đặt phòng') : L('Cancel', 'Hủy'))}</Button>
    <Button variant="danger" disabled={busy || failed || changed || reason.trim().length < 3} onClick={() => void confirm()}>{t(L('Confirm no-show', 'Xác nhận không đến'))}</Button>
  </>}>
    <div className="fd-detail-stack">{!!peers.length && <p className="live-change-warning">{t(L('Other staff are viewing or editing this reservation.', 'Nhân viên khác đang xem hoặc thao tác trên đặt phòng này.'))} {peers.map(peer => peer.name).join(', ')}</p>}<p>{str(obj(booking.guest).name)} · {str(booking.code)} · {t(plan(booking))} · {t(choiceText(booking))}</p>
      <div className="fd-charge-list">
        <div><span>{t(L('Net payments received', 'Đã thu ròng'))}</span><strong><Cash value={paid} /></strong></div>
        <div><span>{t(L('Applicable retained charge', 'Khoản giữ lại theo chính sách'))}</span><strong><Cash value={charge} /></strong></div>
        <div><span>{t(L('Eligible credit to review', 'Khoản đủ điều kiện hoàn cần đối soát'))}</span><strong><Cash value={Math.max(0, paid - charge)} /></strong></div>
        <div><span>{t(L('Outstanding charge', 'Còn phải thu'))}</span><strong><Cash value={Math.max(0, charge - paid)} /></strong></div>
      </div>
      <p>{t(L('Confirming releases the room. Refunds are not sent automatically; fulfilled services and historical terms are included in the server-calculated charge.', 'Xác nhận sẽ giải phóng phòng. Không tự động hoàn tiền; khoản giữ lại do máy chủ tính theo dịch vụ đã cung cấp và điều khoản của đặt phòng.'))}</p>
      <TextArea label={t(L('Reason', 'Lý do'))} value={reason} maxLength={300} disabled={busy || failed} onChange={event => setReason(event.target.value)} />
      {(failed || changed) && <p role="alert">{t(L('Refresh before confirming again.', 'Tải lại đặt phòng trước khi xác nhận lại.'))}</p>}
    </div>
  </Modal>;
}

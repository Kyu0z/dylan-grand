import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Badge, Button, Icon, Modal, NativeSelect, PageHeader, SearchBox, TextArea, TextInput } from '../components/ui';
import { LedgerPagination } from '../components/ledger-pagination';
import { RemoteSelect } from '../components/remote-select';
import { Skeleton } from '../components/skeleton';
import { useLocale } from '../lib/locale';
import { useAdminAuth } from '../lib/admin-auth';
import { ApiError } from '../lib/api-client';
import { translateApiMessage } from '../lib/api-messages';
import { L, type Localized } from '../lib/domain';
import { useBookingPresence, useBookingStale } from '../lib/realtime';
import { hotelNow, displayPickerValue, validPickerValue } from '../lib/date-picker';
import { Cash, StatusValue, date, displayDate, num, obj, options, pathId, plusDays, rows, str, today, useData, useDebouncedText, usePagedData, type Row } from './business-ui';

type CancellationQuote = { quoteKey: string; totalVnd: number; paidVnd: number; fulfilledVnd: number; cancellationFeeVnd: number; refundDueVnd: number; outstandingVnd: number; hotelCaused: boolean; };
const bookingStatuses = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW', 'EXPIRED'];
const paymentStatuses = ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUND_PENDING'];
const paymentStatus = (b: Row) => num(b.balanceVnd) < 0 ? 'REFUND_PENDING' : num(b.paidVnd) <= 0 ? 'UNPAID' : num(b.balanceVnd) <= 0 ? 'PAID' : 'PARTIALLY_PAID';
const tone = (status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' => ['PAID', 'CONFIRMED'].includes(status) ? 'success' : ['PENDING', 'PARTIALLY_PAID', 'REFUND_PENDING'].includes(status) ? 'warning' : ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(status) ? 'danger' : status === 'CHECKED_IN' ? 'info' : 'neutral';
const instant = (value: unknown) => { const d = new Date(str(value)); return Number.isFinite(d.valueOf()) ? displayPickerValue(hotelNow(d), true) : '—'; };
const labels = (values: string[], all: Localized, t: (x: Localized | string) => string) => [{ value: '', label: t(all) }, ...options(values).map(x => ({ value: x.value, label: t(x.label) }))];
function Status({ value }: { value: string; }) { return <Badge tone={tone(value)}><StatusValue value={value} /></Badge>; }
function Section({ title, icon, children }: { title: Localized; icon: string; children: ReactNode; }) {
  const { t } = useLocale();
  return <section className="reservation-section"><h3><Icon name={icon} size={17} />{t(title)}</h3><div className="reservation-section-body">{children}</div></section>;
}
function Fact({ label, children }: { label: Localized; children: ReactNode; }) { const { t } = useLocale(); return <div className="reservation-fact"><span>{t(label)}</span><strong>{children || '—'}</strong></div>; }
function ErrorNotice({ error }: { error: unknown; }) { const { language, t } = useLocale(); return <p className="reservation-error" role="alert">{error instanceof ApiError ? error.messages.map(m => translateApiMessage(m, language, x => x)).join(' · ') : t(L('Unable to load data. Please try again.', 'Không thể tải dữ liệu. Vui lòng thử lại.'))}</p>; }
function RoomImage({ booking }: { booking: Row; }) {
  const urls = obj(booking.roomType).imageUrls;
  const src = Array.isArray(urls) ? urls.find((url): url is string => typeof url === 'string' && /^https:\/\//i.test(url)) : undefined;
  const [failed, setFailed] = useState(false);
  return <div className="reservation-thumbnail">{src && !failed ? <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} /> : <Icon name="bed" size={23} />}</div>;
}
function PaymentTimeline({ booking: b }: { booking: Row; }) {
  const { t } = useLocale();
  const policy = obj(b.paymentPolicySnapshot);
  const transactions = rows(b.payments).slice().sort((a, c) => str(a.createdAt).localeCompare(str(c.createdAt)) || str(a.id).localeCompare(str(c.id)));
  const balance = num(b.balanceVnd);
  const due = ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(str(b.status)) ? num(b.cancelFeeVnd) : num(b.totalVnd);
  return <Section title={L('Payment timeline', 'Tiến trình thanh toán')} icon="wallet">
    <div className="reservation-payment-top"><Status value={paymentStatus(b)} /><span>{policy.paymentChoice === 'FULL' ? t(L('Initial full payment', 'Thanh toán toàn bộ ban đầu')) : policy.paymentChoice === 'DEPOSIT' ? t(L('First-night deposit', 'Cọc đêm đầu')) : t(L('Original payment terms', 'Điều kiện thanh toán ban đầu'))}</span></div>
    {typeof policy.payNowVnd === 'number' && <div className="reservation-finance-line"><span>{t(L('Required initial payment', 'Khoản thanh toán ban đầu'))}</span><strong><Cash value={policy.payNowVnd} /></strong></div>}
    <ol className="reservation-timeline">{transactions.map(p => <li key={str(p.id)} className={p.kind === 'REFUND' ? 'is-refund' : 'is-payment'}><span className="reservation-timeline-mark"><Icon name={p.kind === 'REFUND' ? 'refund' : 'check'} size={14} /></span><div><strong><StatusValue value={p.kind} /> · <StatusValue value={p.method} /></strong><small>{instant(p.createdAt)}{p.reference ? ` · ${str(p.reference)}` : ''}</small></div><strong>{p.kind === 'REFUND' ? '−' : '+'}<Cash value={p.amountVnd} /></strong></li>)}
      {!transactions.length && <li><span className="reservation-timeline-mark"><Icon name="clock" size={14} /></span><div>{t(L('No recorded transactions', 'Chưa có giao dịch được ghi nhận'))}</div></li>}</ol>
    <div className="reservation-finance-line"><span>{t(L('Total reservation', 'Tổng tiền đặt phòng'))}</span><strong><Cash value={b.totalVnd} /></strong></div>
    {due !== num(b.totalVnd) && <div className="reservation-finance-line"><span>{t(L('Amount due after cancellation', 'Nghĩa vụ thanh toán sau hủy'))}</span><strong><Cash value={due} /></strong></div>}
    <div className="reservation-finance-line"><span>{t(L('Net received', 'Đã thu ròng'))}</span><strong><Cash value={b.paidVnd} /></strong></div>
    <div className="reservation-balance"><span>{t(balance < 0 ? L('Refund due', 'Cần hoàn') : L('Outstanding balance', 'Còn phải thu'))}</span><strong><Cash value={Math.abs(balance)} /></strong></div>
    {balance > 0 && ['CONFIRMED', 'CHECKED_IN'].includes(str(b.status)) && Boolean(policy.balanceDue) && <small>{t(policy.balanceDue === 'CHECK_OUT' ? L('Balance due at check-out', 'Thu số dư khi trả phòng') : L('Balance due at check-in', 'Thu số dư khi nhận phòng'))}</small>}
  </Section>;
}
function CancellationDialog({ booking, hotel, onClose, onDone }: { booking: Row; hotel: boolean; onClose: () => void; onDone: () => void; }) {
  const { t } = useLocale(); const { api } = useAdminAuth();
  const revision = useBookingStale(str(booking.code));
  const [quotedRevision, setQuotedRevision] = useState(-1);
  const [quote, setQuote] = useState<CancellationQuote | null>(null);
  const [reason, setReason] = useState(''); const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const lock = useRef(false); const active = useRef(true);
  const path = `/admin/reservations/${pathId(booking.code)}/${hotel ? 'hotel-cancel' : 'cancel'}`;
  const preview = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null); setQuote(null); setAck(false);
    try { const result = await api<CancellationQuote>(`${path}/quote`, { method: 'POST', silentSuccess: true }); if (active.current) { setQuote(result); setQuotedRevision(revision); } }
    catch (e) { if (active.current) setError(e); }
    finally { lock.current = false; if (active.current) setBusy(false); }
  };
  useEffect(() => { active.current = true; void preview(); return () => { active.current = false; }; }, []);
  const confirm = async () => {
    if (lock.current || !quote || quotedRevision !== revision || reason.trim().length < 3 || (hotel && !ack)) return;
    lock.current = true; setBusy(true); setError(null);
    try { await api(path, { method: 'POST', body: { reason: reason.trim(), expectedQuoteKey: quote.quoteKey } }); onDone(); }
    catch (e) { setError(e); setQuote(null); setAck(false); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Modal title={t(hotel ? L('Hotel cancellation', 'Hủy do khách sạn') : L('Cancel under policy', 'Hủy theo chính sách'))} width="lg" onClose={() => { if (!lock.current) onClose(); }} footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>{t(L('Close', 'Đóng'))}</Button><Button variant="danger" disabled={busy || !quote || quotedRevision !== revision || reason.trim().length < 3 || (hotel && !ack)} onClick={() => void confirm()}>{t(L('Confirm cancellation', 'Xác nhận hủy'))}</Button></>}>
    <div className="reservation-dialog"><div><strong>{str(obj(booking.guest).name)}</strong><p>{str(booking.code)} · {str(obj(booking.room).number)} · <StatusValue value={booking.ratePlan} /></p></div>
      {hotel && <div className="reservation-conflict"><h3><Icon name="info" />{t(L('Hotel-caused cancellation only', 'Chỉ hủy do lỗi khách sạn'))}</h3><p>{t(L('All cancellation charges are waived. Do not use this action instead of no-show.', 'Miễn toàn bộ phí hủy. Không sử dụng thao tác này thay cho xác nhận không đến.'))}</p></div>}
      {busy && !quote && <div className="reservation-quote-placeholder"><Skeleton /><Skeleton /><Skeleton /></div>}
      {error !== null && <ErrorNotice error={error} />}
      {quote && <div className="reservation-quote-values">{[[L('Total reservation', 'Tổng tiền đặt phòng'), quote.totalVnd], [L('Net received', 'Đã thu ròng'), quote.paidVnd], [L('Fulfilled services', 'Dịch vụ đã cung cấp'), quote.fulfilledVnd], [L('Cancellation charge', 'Phí hủy dự kiến'), quote.cancellationFeeVnd], [L('Outstanding after cancellation', 'Còn phải thu sau hủy'), quote.outstandingVnd]].map(([label, value], i) => <div className="reservation-finance-line" key={i}><span>{t(label as Localized)}</span><strong><Cash value={value} /></strong></div>)}<div className="reservation-balance"><span>{t(L('Refund due', 'Số tiền cần hoàn'))}</span><strong><Cash value={quote.refundDueVnd} /></strong></div></div>}
      {(!quote || quotedRevision !== revision) && !busy && <Button variant="secondary" icon="refresh" onClick={() => void preview()}>{t(L('Get fresh quote', 'Lấy báo giá mới'))}</Button>}
      {quote && quotedRevision !== revision && <p className="reservation-error">{t(L('Reservation changed. Get a new quote.', 'Đặt phòng đã thay đổi. Vui lòng lấy báo giá mới.'))}</p>}
      <TextArea label={t(L('Cancellation reason', 'Lý do hủy'))} value={reason} minLength={3} maxLength={300} disabled={busy} onChange={e => setReason(e.target.value)} />
      {hotel && <label className="reservation-agreement"><input type="checkbox" checked={ack} disabled={busy} onChange={e => setAck(e.target.checked)} />{t(L('I confirm this cancellation is caused by the hotel.', 'Tôi xác nhận việc hủy xuất phát từ phía khách sạn.'))}</label>}
      <p className="field-help">{t(L('Refunds are processed separately in Payments & Refunds.', 'Khoản hoàn tiền được xử lý riêng tại Thanh toán & hoàn tiền.'))}</p></div>
  </Modal>;
}
function CreateReservationDialog({ onClose, onDone }: { onClose: () => void; onDone: (code: string) => void; }) {
  const { api } = useAdminAuth(); const { t, language } = useLocale();
  const [draft, setDraft] = useState({ roomTypeCode: '', adults: '2', children: '0', guestName: '', guestEmail: '', guestPhone: '', checkIn: today(), checkOut: plusDays(today(), 1), specialRequests: '', choice: 'FLEXIBLE_DEPOSIT', promotionCode: '' });
  const [quote, setQuote] = useState<Row | null>(null); const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const lock = useRef(false); const id = useRef({ payload: '', key: '' });
  const update = (key: keyof typeof draft, value: string) => { setDraft(d => ({ ...d, [key]: value })); setQuote(null); setAccepted(false); setError(null); };
  const ratePlan = draft.choice === 'NON_REFUNDABLE_FULL' ? 'NON_REFUNDABLE' : 'FLEXIBLE';
  const paymentChoice = draft.choice === 'FLEXIBLE_DEPOSIT' ? 'DEPOSIT' : 'FULL';
  const params = { roomTypeCode: draft.roomTypeCode, adults: Number(draft.adults), children: Number(draft.children), checkIn: draft.checkIn, checkOut: draft.checkOut, ratePlan, ...(draft.promotionCode.trim() ? { promotionCode: draft.promotionCode.trim().toUpperCase() } : {}) };
  const valid = Boolean(draft.roomTypeCode && draft.guestName.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.guestEmail.trim()) && Number.isInteger(params.adults) && params.adults >= 1 && params.adults <= 20 && Number.isInteger(params.children) && params.children >= 0 && params.children <= 20 && validPickerValue(draft.checkIn, false) && validPickerValue(draft.checkOut, false) && draft.checkIn >= today() && draft.checkOut > draft.checkIn);
  const preview = async () => { if (!valid || lock.current) return; lock.current = true; setBusy(true); setError(null); setQuote(null); setAccepted(false); try { setQuote(await api<Row>('/admin/reservations/quote', { method: 'POST', body: params, silentSuccess: true })); } catch (e) { setError(e); } finally { lock.current = false; setBusy(false); } };
  const submit = async (event?: FormEvent) => {
    event?.preventDefault(); if (lock.current || !valid || !quote || !accepted) return;
    const payload = { ...params, guestName: draft.guestName.trim(), guestEmail: draft.guestEmail.trim(), ...(draft.guestPhone.trim() ? { guestPhone: draft.guestPhone.trim() } : {}), ...(draft.specialRequests.trim() ? { specialRequests: draft.specialRequests.trim() } : {}), paymentChoice, guaranteeMode: 'HOLD', acceptedLocale: language, acceptedTerms: true, acceptedHoldPolicy: true, expectedTotalVnd: num(quote.totalVnd), expectedRateKey: str(quote.rateKey) };
    const serialized = JSON.stringify(payload); if (id.current.payload !== serialized) id.current = { payload: serialized, key: crypto.randomUUID() };
    lock.current = true; setBusy(true); setError(null);
    try { const result = await api<Row>('/admin/reservations', { method: 'POST', body: { ...payload, clientRequestId: id.current.key } }); onDone(str(result.code)); }
    catch (e) { setError(e); if (e instanceof ApiError && e.status === 409) { setQuote(null); setAccepted(false); } }
    finally { lock.current = false; setBusy(false); }
  };
  const initial = paymentChoice === 'FULL' ? num(quote?.totalVnd) : num(obj(quote?.paymentPolicy).requiredDepositVnd);
  return <Modal title={t(L('Create reservation', 'Tạo đặt phòng'))} width="lg" onClose={() => { if (!lock.current) onClose(); }} footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>{t(L('Close', 'Đóng'))}</Button><Button disabled={busy || !valid || !quote || !accepted} onClick={() => void submit()}>{t(L('Create payment hold', 'Tạo giữ chỗ thanh toán'))}</Button></>}>
    <form className="reservation-dialog" onSubmit={submit}>
      <RemoteSelect source="published-room-types" label={t(L('Room type', 'Hạng phòng'))} value={draft.roomTypeCode} onChange={e => update('roomTypeCode', e.target.value)} disabled={busy} />
      <div className="reservation-facts">{([['adults', L('Adults', 'Người lớn'), 'number'], ['children', L('Children', 'Trẻ em'), 'number'], ['checkIn', L('Check-in', 'Nhận phòng'), 'date'], ['checkOut', L('Check-out', 'Trả phòng'), 'date'], ['guestName', L('Guest name', 'Tên khách'), 'text'], ['guestEmail', L('Email', 'Email'), 'email'], ['guestPhone', L('Phone', 'Điện thoại'), 'text'], ['promotionCode', L('Promotion code', 'Mã ưu đãi'), 'text']] as const).map(([key, label, type]) => <TextInput key={key} label={t(label)} type={type} value={draft[key]} disabled={busy} min={type === 'number' ? key === 'adults' ? 1 : 0 : type === 'date' ? key === 'checkIn' ? today() : (validPickerValue(draft.checkIn, false) ? plusDays(draft.checkIn, 1) : today()) : undefined} max={type === 'number' ? 20 : undefined} maxLength={key === 'guestPhone' ? 32 : key === 'promotionCode' ? 32 : key === 'guestName' ? 120 : 180} onChange={e => update(key, e.target.value)} />)}</div>
      <NativeSelect label={t(L('Rate and initial payment', 'Gói giá và thanh toán ban đầu'))} value={draft.choice} disabled={busy} onChange={e => update('choice', e.target.value)} choices={[{ value: 'FLEXIBLE_DEPOSIT', label: t(L('Flexible · First-night deposit', 'Linh hoạt · Cọc đêm đầu')) }, { value: 'FLEXIBLE_FULL', label: t(L('Flexible · Full payment', 'Linh hoạt · Thanh toán toàn bộ')) }, { value: 'NON_REFUNDABLE_FULL', label: t(L('Non-refundable · Full payment', 'Không hoàn tiền · Thanh toán toàn bộ')) }]} />
      <TextArea label={t(L('Special requests', 'Yêu cầu đặc biệt'))} maxLength={500} value={draft.specialRequests} disabled={busy} onChange={e => update('specialRequests', e.target.value)} />
      <Button type="button" variant="secondary" icon="search" disabled={busy || !valid} onClick={() => void preview()}>{t(L('Review quote', 'Xem báo giá'))}</Button>
      {error !== null && <ErrorNotice error={error} />}
      {quote && <div className="reservation-quote-values"><div className="reservation-finance-line"><span>{t(L('Total reservation', 'Tổng tiền đặt phòng'))}</span><strong><Cash value={quote.totalVnd} /></strong></div><div className="reservation-balance"><span>{t(L('Initial payment required', 'Khoản thanh toán ban đầu'))}</span><strong><Cash value={initial} /></strong></div><p>{t(L('Hold lasts 15 minutes. Record actual cash/bank payment in Payments & Refunds; confirmation is automatic when the required payment is received.', 'Giữ chỗ 15 phút. Ghi nhận tiền mặt/chuyển khoản thực nhận tại Thanh toán & hoàn tiền; hệ thống tự xác nhận khi đủ khoản thanh toán ban đầu.'))}</p><p>{ratePlan === 'NON_REFUNDABLE' ? t(L('Room payment is non-refundable under the agreed policy.', 'Tiền phòng không hoàn theo chính sách đã thống nhất.')) : t(L('Flexible: free cancellation at least 48 hours before check-in; late cancellation before check-in retains the first night. Remaining balance is due at check-out.', 'Linh hoạt: miễn phí hủy trước ít nhất 48 giờ; hủy muộn trước giờ nhận phòng giữ phí đêm đầu. Thu số dư khi trả phòng.'))}</p><p>{t(paymentChoice === 'FULL' || initial === num(quote.totalVnd) ? L('Arrival hold lasts until scheduled check-out.', 'Giữ phòng đến giờ trả phòng dự kiến.') : L('Arrival hold lasts up to 24 hours after scheduled check-in, no later than check-out.', 'Giữ phòng tối đa 24 giờ từ giờ nhận phòng, không vượt giờ trả phòng.'))}</p><p>{t(L('After the arrival hold expires, no-show retains the guaranteed room-night charges. Cancellation under policy closes at scheduled check-in.', 'Khi hết hạn giữ phòng, phí không đến giữ lại tiền các đêm đã được bảo đảm. Hủy theo chính sách đóng từ giờ nhận phòng dự kiến.'))}</p><label className="reservation-agreement"><input type="checkbox" checked={accepted} disabled={busy} onChange={e => setAccepted(e.target.checked)} />{t(L('Guest accepts the quoted price and booking, payment, cancellation and no-show terms.', 'Khách đồng ý báo giá và điều khoản đặt phòng, thanh toán, hủy và không đến.'))}</label></div>}
    </form>
  </Modal>;
}
export function ReservationWorkspace() {
  const { t, language } = useLocale(); const { user } = useAdminAuth();
  const manager = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const [search, setSearch] = useState(''), [status, setStatus] = useState(() => { const status = new URLSearchParams(window.location.search).get('status') ?? ''; return bookingStatuses.includes(status) ? status : ''; }), [payment, setPayment] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [sort, setSort] = useState('newest');
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('reservation') ?? '');
  const [create, setCreate] = useState(false); const [cancel, setCancel] = useState<{ booking: Row; hotel: boolean; } | null>(null);
  const [clock, setClock] = useState(Date.now);
  const requested = useRef(Boolean(code));
  useEffect(() => { const fn = () => { const next = new URLSearchParams(window.location.search).get('reservation') ?? ''; requested.current = Boolean(next); setCode(next); const status = new URLSearchParams(window.location.search).get('status'); if (status !== null) setStatus(bookingStatuses.includes(status) ? status : ''); }; window.addEventListener('dgh:route-target', fn); const timer = window.setInterval(() => setClock(Date.now()), 30_000); return () => { window.removeEventListener('dgh:route-target', fn); window.clearInterval(timer); }; }, []);
  const searchTerm = useDebouncedText(search);
  const rangeValid = (!from || validPickerValue(from, false)) && (!to || validPickerValue(to, false)) && (!from || !to || from <= to);
  const list = usePagedData(rangeValid ? '/admin/reservations' : null, { search: searchTerm, status, payment, from, to, sort }, { cachePaths: true });
  useEffect(() => { if (!list.loading && !list.failed && rangeValid && !requested.current && !list.items.some(b => b.code === code)) setCode(str(list.items[0]?.code)); }, [list.data, list.loading, list.failed, code, rangeValid]);
  const selected = useData<Row>(code ? `/admin/reservations/${pathId(code)}` : null, { cachePaths: true });
  const b = selected.data?.code === code ? selected.data : null;
  const peers = useBookingPresence(cancel ? str(cancel.booking.code) : code, cancel ? 'edit' : 'viewing');
  const reload = () => { list.reload(); selected.reload(); };
  const reset = () => { requested.current = false; setCode(''); };
  const policy = obj(b?.paymentPolicySnapshot), arrival = obj(b?.arrival);
  const canPolicy = !!b && ['PENDING', 'CONFIRMED'].includes(str(b.status)) && b.canCancel !== false && (!arrival.modern || clock < Date.parse(str(policy.checkInAt))) && (b.status !== 'PENDING' || clock < Date.parse(str(b.holdExpiresAt)));
  const canHotel = !!b && manager && b.status === 'CONFIRMED';
  const fresh = !selected.refreshing && !selected.refreshFailed && !selected.loading;
  return <div className="page-stack reservation-workspace-page">
    <PageHeader title={t(L('Reservations', 'Đặt phòng'))} description={t(L('Manage reservations, payment status and guest requests.', 'Quản lý đặt phòng, theo dõi thanh toán và xử lý yêu cầu của khách.'))} action={<div className="reservation-header-actions"><Button variant="secondary" icon="refresh" onClick={reload}>{t(L('Refresh', 'Tải lại'))}</Button><Button icon="plus" onClick={() => setCreate(true)}>{t(L('New reservation', 'Tạo đặt phòng'))}</Button></div>} />
    <div className="reservation-filter-bar"><NativeSelect label={t(L('Payment status', 'Trạng thái thanh toán'))} value={payment} choices={labels(paymentStatuses, L('All payments', 'Tất cả thanh toán'), t)} onChange={e => { reset(); setPayment(e.target.value); }} /><NativeSelect label={t(L('Booking status', 'Trạng thái đặt phòng'))} value={status} choices={labels(bookingStatuses, L('All statuses', 'Tất cả trạng thái'), t)} onChange={e => { reset(); setStatus(e.target.value); }} /><div className="reservation-filter-dates"><TextInput label={t(L('Stay from', 'Lưu trú từ'))} type="date" value={from} onChange={e => { reset(); setFrom(e.target.value); }} /><TextInput label={t(L('To', 'Đến'))} type="date" value={to} min={from || undefined} onChange={e => { reset(); setTo(e.target.value); }} /></div><div className="reservation-filter-search"><span className="form-label">{t(L('Search', 'Tìm kiếm'))}</span><SearchBox value={search} onChange={value => { reset(); setSearch(value); }} placeholder={t(L('Code, guest, room, phone…', 'Mã đặt, khách, phòng, SĐT…'))} /></div></div>
    {!rangeValid && <p className="reservation-error">{t(L('Invalid reservation date range.', 'Khoảng ngày đặt phòng không hợp lệ.'))}</p>}
    <div className="reservation-master-detail">
      <section className="reservation-list-panel"><div className="reservation-panel-heading"><div><h2>{t(L('Reservation list', 'Danh sách đặt phòng'))}</h2><small>{list.pagination.totalItems} {t(L('reservations', 'đặt phòng'))}</small></div><NativeSelect aria-label={t(L('Sort', 'Sắp xếp'))} value={sort} choices={[{ value: 'newest', label: t(L('Newest first', 'Mới nhất')) }, { value: 'oldest', label: t(L('Oldest first', 'Cũ nhất')) }]} onChange={e => { reset(); setSort(e.target.value); }} /></div>
        <div className="reservation-list-rows">{list.loading ? Array.from({ length: 5 }, (_, i) => <div key={i} className="reservation-list-placeholder"><Skeleton /><Skeleton width="65%" /></div>) : list.failed ? <Button variant="secondary" onClick={list.reload}>{t(L('Retry', 'Thử lại'))}</Button> : list.items.length ? list.items.map(r => <button key={str(r.code)} type="button" className={`reservation-list-row${r.code === code ? ' is-selected' : ''}`} aria-pressed={r.code === code} onClick={() => { requested.current = false; setCode(str(r.code)); }}><RoomImage booking={r} /><div className="reservation-row-identity"><strong>{str(r.code)}</strong><span>{str(obj(r.guest).name)} · {t(L('Room', 'Phòng'))} {str(obj(r.room).number)}</span><small>{str(obj(r.roomType)[language === 'vi' ? 'nameVi' : 'nameEn'])}</small></div><div className="reservation-row-dates"><small>{t(L('Stay', 'Lưu trú'))}</small><strong>{displayDate(r.checkIn)} – {displayDate(r.checkOut)}</strong><Status value={str(r.status)} /></div><div className="reservation-row-money"><small>{t(L('Net received', 'Đã thu ròng'))}</small><strong><Cash value={r.paidVnd} /></strong><small>{t(num(r.balanceVnd) < 0 ? L('Refund due', 'Cần hoàn') : L('Balance', 'Số dư'))}: <Cash value={Math.abs(num(r.balanceVnd))} /></small><Status value={paymentStatus(r)} /></div></button>) : <p className="reservation-empty">{t(L('No reservations match.', 'Không có đặt phòng phù hợp.'))}</p>}</div>
        <LedgerPagination {...list.pagination} onPage={n => { reset(); list.pagination.onPage(n); }} onPageSize={n => { reset(); list.pagination.onPageSize(n); }} />
      </section>
      <section className="reservation-detail-panel" aria-busy={selected.loading}>
        {!code ? <p className="reservation-empty">{t(L('Select a reservation', 'Chọn một đặt phòng'))}</p> : selected.loading ? <div className="reservation-detail-placeholder">{Array.from({ length: 5 }, (_, i) => <div key={i}><Skeleton width="35%" /><Skeleton /><Skeleton width="75%" /></div>)}</div> : selected.failed || !b ? <Button variant="secondary" onClick={selected.reload}>{t(L('Retry', 'Thử lại'))}</Button> : <>
          <div className="reservation-panel-heading"><div><h2>{t(L('Reservation details', 'Chi tiết đặt phòng'))}</h2><strong>{code}</strong><small>{str(obj(b.guest).name)}</small></div><Status value={str(b.status)} /></div>
          {!!peers.length && <p className="field-help"><Icon name="users" size={15} /> {t(L('Other staff viewing', 'Nhân viên cùng xem'))}: {peers.map(p => p.name).join(', ')}</p>}
          {selected.refreshFailed && <p className="reservation-error">{t(L('Refresh before continuing.', 'Vui lòng tải lại trước khi thao tác.'))}</p>}
          <Section title={L('Reservation overview', 'Tổng quan đặt phòng')} icon="clipboard"><div className="reservation-facts"><Fact label={L('Room', 'Phòng')}>{str(obj(b.room).number)} · {str(obj(b.roomType)[language === 'vi' ? 'nameVi' : 'nameEn'])}</Fact><Fact label={L('Guests', 'Số khách')}>{num(b.adults)} {t(L('adults', 'người lớn'))} · {num(b.children)} {t(L('children', 'trẻ em'))}</Fact><Fact label={L('Rate plan', 'Gói giá')}><StatusValue value={b.ratePlan} /></Fact><Fact label={L('Created', 'Ngày đặt')}>{instant(b.createdAt)}</Fact></div>{b.specialRequests ? <Fact label={L('Special requests', 'Yêu cầu đặc biệt')}>{str(b.specialRequests)}</Fact> : null}</Section>
          <Section title={L('Guest information', 'Thông tin khách')} icon="users"><div className="reservation-facts"><Fact label={L('Name', 'Họ và tên')}>{str(obj(b.guest).name)}</Fact><Fact label={L('Phone', 'Điện thoại')}>{str(obj(b.guest).phone)}</Fact><Fact label={L('Email', 'Email')}>{str(obj(b.guest).email)}</Fact></div></Section>
          <Section title={L('Stay dates', 'Thời gian lưu trú')} icon="calendar"><div className="reservation-facts"><Fact label={L('Check-in', 'Nhận phòng')}>{policy.checkInAt ? instant(policy.checkInAt) : displayDate(b.checkIn)}</Fact><Fact label={L('Check-out', 'Trả phòng')}>{policy.checkOutAt ? instant(policy.checkOutAt) : displayDate(b.checkOut)}</Fact><Fact label={L('Nights', 'Số đêm')}>{(Date.parse(date(b.checkOut)) - Date.parse(date(b.checkIn))) / 86400000}</Fact>{b.status === 'PENDING' && <Fact label={L('Payment hold expires', 'Hạn giữ chỗ thanh toán')}>{instant(b.holdExpiresAt)}</Fact>}</div></Section>
          <PaymentTimeline booking={b} />
          <div className="reservation-action-dock"><h3>{t(L('Reservation actions', 'Thao tác đặt phòng'))}</h3><div className="reservation-action-grid">{canHotel && <Button className="folio-action folio-action-adjust" variant="secondary" icon="hotel" disabled={!fresh} onClick={() => setCancel({ booking: b, hotel: true })}>{t(L('Hotel cancellation', 'Hủy do khách sạn'))}</Button>}{canPolicy && <Button className="folio-action folio-action-refund" variant="secondary" icon="close" disabled={!fresh} onClick={() => setCancel({ booking: b, hotel: false })}>{t(L('Cancel under policy', 'Hủy theo chính sách'))}</Button>}</div>{!canHotel && !canPolicy && <p className="field-help">{t(L('No cancellation actions available for this reservation.', 'Không có thao tác hủy khả dụng cho đặt phòng này.'))}</p>}{b.status === 'PENDING' && <p className="field-help">{t(b.paymentOrder ? L('Online confirmation requires verified payment.', 'Xác nhận trực tuyến cần thanh toán đã xác minh.') : L('Record the required initial payment in Payments & Refunds. Confirmation is automatic.', 'Ghi nhận đủ khoản thanh toán ban đầu tại Thanh toán & hoàn tiền. Hệ thống tự xác nhận.'))}</p>}</div>
        </>}
      </section>
    </div>
    {create && <CreateReservationDialog onClose={() => setCreate(false)} onDone={next => { setCreate(false); requested.current = true; setCode(next); reload(); }} />}
    {cancel && <CancellationDialog booking={cancel.booking} hotel={cancel.hotel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); reload(); }} />}
  </div>;
}

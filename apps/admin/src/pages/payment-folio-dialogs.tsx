import { useRef, useState } from 'react';
import { Button, Modal, TextArea, Icon } from '../components/ui';
import { RemoteSelect } from '../components/remote-select';
import { MoneyInput } from '../components/money-input';
import { GuestContact } from '../components/guest-contact';
import { useAdminAuth } from '../lib/admin-auth';
import { useLocale } from '../lib/locale';
import { L, formatMoney } from '../lib/domain';
import { useBookingStale } from '../lib/realtime';
import { DataState, num, obj, str, pathId, useData, type Row } from './business-ui';

type Props = { kind: 'service' | 'adjust'; booking: Row; onClose: () => void; onDone: () => void };
export function PaymentFolioDialog({ kind, booking, onClose, onDone }: Props) {
  const { api } = useAdminAuth();
  const { t, language } = useLocale();
  const tr = (en: string, vi: string) => t(L(en, vi));
  const code = str(booking.code);
  const revision = useBookingStale(code, '', true);
  const folio = useData<Row>(`/admin/payments/reservations/${pathId(code)}/folio`, { refreshKey: revision });
  const [service, setService] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [direction, setDirection] = useState<'increase' | 'decrease'>('increase');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const idempotency = useRef<{ payload: string; key: string } | null>(null);
  const price = useData<Row>(kind === 'service' && service ? `/admin/payments/services/${pathId(service)}` : null, { refreshKey: revision });
  const current = folio.data ?? booking;
  const due = num(current.dueVnd), received = num(current.netReceived), oldBalance = due - received;
  const unit = price.data?.priceVnd;
  const serviceValid = typeof unit === 'number' && Number.isSafeInteger(unit) && unit >= 0 && str(price.data?.code) === service;
  const amountValue = Number(amount);
  const adjustment = kind === 'service' ? serviceValid ? Number(unit) * quantity : 0 : (direction === 'decrease' ? -1 : 1) * (Number.isSafeInteger(amountValue) ? amountValue : 0);
  const newDue = due + adjustment, balance = newDue - received;
  const valid = !busy && !failed && !folio.loading && !folio.failed && !folio.refreshFailed && !folio.refreshing && (kind !== 'adjust' || current.refundInProgress !== true) && ['CONFIRMED', 'CHECKED_IN'].includes(str(current.bookingStatus)) && current.arrivalMutationLocked !== true && Number.isSafeInteger(newDue) && newDue >= 0 && newDue <= 2000000000 && (kind === 'service' ? serviceValid && !price.loading && !price.refreshing && !price.failed && !price.refreshFailed && quantity >= 1 && quantity <= 30 : /^\d+$/.test(amount) && amountValue > 0 && amountValue <= 2000000000 && reason.trim().length >= 5 && reason.trim().length <= 300);
  const money = (n: number) => formatMoney(n, language);
  const balanceName = (n: number) => n < 0 ? tr('To refund', 'Cần hoàn') : n === 0 ? tr('Settled', 'Đã quyết toán') : tr('Outstanding balance', 'Còn phải thu');
  const submit = async () => {
    if (!valid || lock.current) return;
    const body = kind === 'service' ? { serviceCode: service, quantity, expectedUnitPriceVnd: unit, expectedDueVnd: due, expectedNetReceivedVnd: received } : { amountVnd: adjustment, reason: reason.trim(), expectedDueVnd: due, expectedNetReceivedVnd: received };
    const payload = JSON.stringify(body);
    if (!idempotency.current || idempotency.current.payload !== payload) idempotency.current = { payload, key: crypto.randomUUID() };
    const key = idempotency.current.key;
    lock.current = true; setBusy(true); setFailed(false);
    try {
      await api(kind === 'service' ? `/admin/promotions/reservations/${pathId(code)}/services` : `/admin/payments/reservations/${pathId(code)}/adjustments`, { method: 'POST', body: { ...body, ...(kind === 'service' ? { clientRequestId: key } : { idempotencyKey: key }) } });
      onDone();
    } catch { setFailed(true); folio.reload(); price.reload(); }
    finally { lock.current = false; setBusy(false); }
  };
  const line = (label: string, value: number, signed = false) => <div className="finance-value-line"><span>{label}</span><strong className={signed ? value < 0 ? 'finance-positive' : 'finance-gold' : ''}>{signed && value > 0 ? '+' : ''}{money(value)}</strong></div>;
  return <Modal width={kind === 'service' ? 'lg' : 'md'} title={kind === 'service' ? tr('Add extra service', 'Thêm dịch vụ') : tr('Adjust folio', 'Điều chỉnh công nợ')} onClose={() => { if (!busy) onClose(); }} footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>{tr('Cancel', 'Hủy')}</Button><Button disabled={!valid} onClick={() => void submit()} icon={kind === 'service' ? 'package-plus' : 'sliders'}>{busy ? tr('Saving…', 'Đang lưu…') : kind === 'service' ? tr('Add service', 'Thêm dịch vụ') : tr('Confirm adjustment', 'Xác nhận điều chỉnh')}</Button></>}>
    <div className="finance-dialog">
      <div><strong>{str(obj(current.guest).name) || code}</strong><GuestContact phone={obj(current.guest).phone} email={obj(current.guest).email} /><p className="finance-muted">{code}{str(obj(current.room).number) && ` · ${tr('Room', 'Phòng')} ${str(obj(current.room).number)}`}</p></div>
      {kind === 'service' ? <div className="finance-service-layout">
        <div className="finance-fields"><h3>{tr('Service information', 'Thông tin dịch vụ')}</h3><RemoteSelect source="services" label={tr('Service', 'Dịch vụ')} value={service} disabled={busy} onChange={e => setService(e.target.value)} />
          {service && <DataState {...price}><div className="finance-summary"><span className="finance-muted">{tr('Current unit price', 'Đơn giá hiện tại')}</span><strong className="finance-gold">{serviceValid ? money(Number(unit)) : '—'}</strong></div></DataState>}
          <label className="form-label">{tr('Quantity', 'Số lượng')}</label><div className="finance-quantity"><Button variant="secondary" disabled={busy || quantity <= 1} aria-label={tr('Decrease quantity', 'Giảm số lượng')} onClick={() => setQuantity(q => q - 1)}>−</Button><strong>{quantity}</strong><Button variant="secondary" disabled={busy || quantity >= 30} aria-label={tr('Increase quantity', 'Tăng số lượng')} onClick={() => setQuantity(q => q + 1)}>+</Button></div><span className="finance-muted">{tr('Initial status', 'Trạng thái ban đầu')} · {tr('Requested', 'Đã yêu cầu')}</span>
        </div>
        <div className="finance-summary"><h3>{tr('Cost summary', 'Tổng hợp chi phí')}</h3><strong>{serviceValid ? str(price.data?.[language === 'vi' ? 'nameVi' : 'name']) || str(price.data?.name) : tr('Select a service', 'Chọn dịch vụ')}</strong><span className="finance-muted">{serviceValid ? `${money(Number(unit))} × ${quantity}` : '—'}</span><strong className="finance-large finance-gold">{serviceValid ? money(adjustment) : '—'}</strong>{line(balanceName(oldBalance), Math.abs(oldBalance))}{line(tr('Additional charge', 'Phát sinh thêm'), adjustment, true)}<div className="finance-total"><span>{balanceName(balance)}</span><strong>{serviceValid ? money(Math.abs(balance)) : '—'}</strong></div></div>
      </div> : <>
        <label className="form-label">{tr('Adjustment type', 'Loại điều chỉnh')}</label><div className="finance-direction">{(['increase', 'decrease'] as const).map(item => <button key={item} type="button" disabled={busy} aria-pressed={direction === item} className={`finance-choice ${item}`} onClick={() => setDirection(item)}><Icon name={item === 'increase' ? 'plus' : 'refund'} /><strong>{item === 'increase' ? tr('Increase balance', 'Tăng công nợ') : tr('Decrease balance', 'Giảm công nợ')}</strong><small>{item === 'increase' ? tr('Additional charge', 'Bổ sung khoản phí') : tr('Waiver or compensation', 'Miễn phí hoặc bồi thường')}</small></button>)}</div>
        <MoneyInput label={tr('Adjustment amount (VND)', 'Số tiền điều chỉnh (VND)')} value={amount} onValueChange={setAmount} min={1} max={2000000000} disabled={busy} /><TextArea label={tr('Reason', 'Lý do điều chỉnh')} value={reason} onChange={e => setReason(e.target.value)} maxLength={300} rows={3} disabled={busy} /><small className="finance-muted">{reason.length}/300 · {tr('At least 5 characters', 'Tối thiểu 5 ký tự')}</small>
        <div className="finance-summary"><h3>{tr('Financial impact', 'Tác động tài chính')}</h3>{line(tr('Current amount due', 'Tổng phải thu hiện tại'), due)}{line(tr('Net received', 'Đã thu ròng'), received)}{line(tr('Adjustment', 'Khoản điều chỉnh'), adjustment, true)}{line(tr('New amount due', 'Tổng phải thu mới'), newDue)}<div className="finance-total"><span>{balanceName(balance)}</span><strong>{money(Math.abs(balance))}</strong></div></div>
        {newDue < 0 ? <p role="alert" className="finance-error">{tr('Total obligation cannot be negative.', 'Tổng nghĩa vụ thanh toán không được âm.')}</p> : balance < 0 && <p className="finance-gold">{tr('A refundable balance may arise. Review eligibility in the refund workflow.', 'Phát sinh số dư cần hoàn. Kiểm tra điều kiện trong luồng hoàn tiền.')}</p>}
      </>}
      {(folio.refreshing || price.refreshing) && <small className="finance-muted">{tr('Updating current values…', 'Đang cập nhật số liệu…')}</small>}
      {(failed || folio.failed || folio.refreshFailed || price.refreshFailed) && <div className="finance-error" role="alert">{failed ? tr('The operation did not return success. Close this dialog and inspect the latest folio before attempting another operation.', 'Thao tác chưa trả về thành công. Đóng cửa sổ và kiểm tra công nợ mới nhất trước khi thực hiện lại.') : tr('Review the latest values before continuing.', 'Kiểm tra số liệu mới nhất trước khi tiếp tục.')} <Button variant="secondary" onClick={() => { folio.reload(); price.reload(); }}>{tr('Refresh', 'Tải lại')}</Button></div>}
      <p className="finance-muted">{kind === 'service' ? tr('The charge is added to the folio. No payment is collected.', 'Chi phí được cộng vào công nợ. Không thực hiện thu tiền.') : tr('Only the payment obligation changes. No money is collected or refunded.', 'Chỉ thay đổi nghĩa vụ thanh toán, không thu hoặc hoàn tiền.')}</p>
    </div>
  </Modal>;
}

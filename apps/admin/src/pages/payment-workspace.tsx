import { Fragment, useEffect, useRef, useState, type ReactNode, type MouseEvent, type KeyboardEvent } from 'react';
import { Button, Card, Icon, Modal, NativeSelect, SearchBox, TextInput } from '../components/ui';
import { LedgerPagination } from '../components/ledger-pagination';
import { useAdminAuth } from '../lib/admin-auth';
import { useLocale } from '../lib/locale';
import { L, type Localized } from '../lib/domain';
import { displayPickerValue, hotelNow, parseCalendarDate } from '../lib/date-picker';
import { Cash, DataState, displayDate, obj, options, pathId, plusDays, StatusValue, str, useData, useDebouncedText, usePagedData, type Row } from './business-ui';
import './payment-workspace.css';
type Tab = 'online' | 'refunds' | 'ledger';
type Detail = {
    kind: 'online' | 'refund' | 'ledger';
    row: Row;
    result?: Row;
};
const query = (key: string) => new URLSearchParams(window.location.search).get(key) ?? '';
const targetTab = (manager: boolean): Tab => !manager ? 'ledger' : query('section') === 'refunds' ? 'refunds' : query('section') === 'ledger' ? 'ledger' : 'online';
const stamp = (value: unknown) => { const d = new Date(str(value)); return Number.isFinite(d.valueOf()) ? displayPickerValue(hotelNow(d), true) : '—'; };
const groupDate = (value: unknown) => { const d = new Date(str(value)); return Number.isFinite(d.valueOf()) ? hotelNow(d).slice(0, 10) : ''; };
const validDate = (value: string) => parseCalendarDate(value) ? value : '';
const inclusiveEnd = (value: string) => validDate(value) ? plusDays(value, -1) : '';
const bookingCode = (r: Row) => str(obj(r.booking).code);
const refundCode = (r: Row) => bookingCode(obj(r.paymentOrder));
// Preserve native controls inside each row (booking links and reconciliation).
function detailRow(label: string, open: () => void) {
    return {
        className: 'finance-clickable-row',
        tabIndex: 0,
        'aria-label': label,
        onClick: (event: MouseEvent<HTMLTableRowElement>) => {
            if (!(event.target instanceof Element) || event.target.closest('button, a, input, select, textarea, [role="button"]'))
                return;
            open();
        },
        onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
            if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key))
                return;
            event.preventDefault();
            open();
        },
    };
}
function PaymentStatus({ value, refund = false }: {
    value: unknown;
    refund?: boolean;
}) {
    const { t } = useLocale();
    const s = str(value);
    const tone = ['SUCCEEDED', 'PAYMENT'].includes(s) ? 'positive' : ['REVIEW_REQUIRED', 'REFUND', 'FAILED'].includes(s) ? 'negative' : ['PENDING', 'PROCESSING'].includes(s) ? 'gold' : 'muted';
    return <span className={`finance-status finance-${tone}`}>
      <i />
      {s === 'PENDING' ? t(L('Awaiting payment', 'Chờ thanh toán')) : refund && s === 'SUCCEEDED' ? t(L('Refunded', 'Đã hoàn')) : s === 'FAILED' ? t(L('Failed', 'Thất bại')) : <StatusValue value={s}/>}
    </span>;
}
function DetailDialog({ detail, close }: {
    detail: Detail;
    close: () => void;
}) {
    const { t } = useLocale();
    const tr = (en: string, vi: string) => t(L(en, vi));
    const d = useData<Row>(detail.kind === 'refund' ? `/admin/payments/online-refunds/${pathId(detail.row.id)}` : null);
    const r = d.data ?? detail.row;
    const order = detail.kind === 'refund' ? obj(r.paymentOrder) : r;
    const code = detail.kind === 'refund' ? refundCode(r) : bookingCode(r);
    const line = (label: string, value: ReactNode) => <div className="finance-detail-field"><span>{label}</span><strong>{value}</strong></div>;
    return <Modal title={detail.kind === 'refund' ? tr('Refund request details', 'Chi tiết yêu cầu hoàn tiền') : tr('Transaction details', 'Chi tiết giao dịch')} onClose={close} width="lg" footer={<>
        <Button variant="secondary" onClick={close}>{tr('Close', 'Đóng')}</Button>
        {detail.kind === 'refund' && <Button icon="refresh" variant="secondary" disabled={d.loading || d.refreshing} onClick={d.reload}>{tr('Refresh stored status', 'Tải lại trạng thái')}</Button>}
      </>}>
    <div className="finance-dialog">
      <div className="finance-detail-grid">
        {line(tr('Reservation', 'Đặt phòng'), code || '—')}{line(tr('Amount', 'Số tiền'), <Cash value={r.amountVnd}/>)}
        {detail.kind === 'ledger' ? <>{line(tr('Kind', 'Loại'), <StatusValue value={r.kind}/>)}{line(tr('Method', 'Phương thức'), <StatusValue value={r.method}/>)}{line(tr('Reference', 'Mã tham chiếu'), str(r.reference) || '—')}{line(tr('Recorded by (ID)', 'Người ghi nhận (ID)'), str(r.actorId) || '—')}{line(tr('Note', 'Ghi chú'), str(r.note) || '—')}</> : <>{line(tr('Provider', 'Nhà cung cấp'), str(order.provider) || '—')}{line(tr('Environment', 'Môi trường'), str(order.environment) || '—')}{line(tr('Status', 'Trạng thái'), <PaymentStatus value={r.status} refund={detail.kind === 'refund'}/>)}{line(tr('Order reference', 'Mã lệnh'), str(order.id) || '—')}{line(tr('Original transaction', 'Giao dịch gốc'), str(order.transactionRef) || '—')}{detail.kind === 'online' ? <>{line(tr('Channel', 'Kênh'), str(r.channel) || '—')}{line(tr('Expires at', 'Hết hạn'), stamp(r.expiresAt))}</> : <>{line(tr('Refund reference', 'Mã hoàn tiền'), str(r.providerRef) || '—')}{line(tr('Request ID', 'Mã yêu cầu'), str(r.id) || '—')}{line(tr('Requested by (ID)', 'Người yêu cầu (ID)'), str(r.actorId) || '—')}{line(tr('Updated at', 'Cập nhật'), stamp(r.updatedAt))}</>}</>}
        {line(tr('Created at', 'Thời gian tạo'), stamp(r.createdAt))}
      </div>
      {detail.result && <div className="finance-summary">
            <h3>{tr('Provider query result', 'Kết quả truy vấn nhà cung cấp')}</h3>
            {line(tr('Response code', 'Mã phản hồi'), str(detail.result.responseCode))}
            {line(tr('Transaction status code', 'Mã trạng thái giao dịch'), str(detail.result.transactionStatus))}
            <p className="finance-muted">{tr('A query response alone does not prove payment success. Review the recorded order status above.', 'Phản hồi truy vấn không đồng nghĩa thanh toán thành công. Kiểm tra trạng thái lệnh đã ghi nhận ở trên.')}</p>
          </div>}
      {detail.kind === 'refund' && <>
            <p className="finance-muted">{tr('This screen reads the latest recorded refund status. It does not issue a new refund or query the provider for a refund result.', 'Màn này đọc trạng thái hoàn tiền mới nhất đã lưu. Không gửi lệnh hoàn mới hoặc truy vấn kết quả hoàn tại cổng thanh toán.')}</p>
            {['PROCESSING', 'REVIEW_REQUIRED'].includes(str(r.status)) && <div className="finance-warning" role="alert">{tr('Verify this request using the original transaction and refund reference in the merchant portal or with VNPAY. Do not retry until the outcome is confirmed.', 'Đối chiếu yêu cầu bằng mã giao dịch gốc và mã hoàn tiền trên cổng Merchant hoặc với VNPAY. Không gửi lại lệnh khi chưa xác minh kết quả.')}</div>}
            {(d.loading || d.refreshing) && <span className="finance-muted">{tr('Checking recorded status…', 'Đang kiểm tra trạng thái đã lưu…')}</span>}
            {(d.failed || d.refreshFailed) && <span className="finance-error">{tr('Unable to refresh. Values shown may be outdated.', 'Không tải được trạng thái mới. Dữ liệu hiển thị có thể đã cũ.')}</span>}
          </>}
    
      </div>
  
    </Modal>;
}
export function PaymentWorkspace({ manager, refreshKey, onSelect, onChanged }: {
    manager: boolean;
    refreshKey: number;
    onSelect: (code: string) => void;
    onChanged: () => void;
}) {
    const { t } = useLocale();
    const { api } = useAdminAuth();
    const tr = (en: string, vi: string) => t(L(en, vi));
    const [tab, setTab] = useState<Tab>(() => targetTab(manager));
    const [onlineSearch, setOnlineSearch] = useState('');
    const [onlineStatus, setOnlineStatus] = useState('');
    const [refundStatus, setRefundStatus] = useState(() => query('review') === '1' ? 'review' : '');
    const [ledgerSearch, setLedgerSearch] = useState('');
    const [kind, setKind] = useState(() => query('kind'));
    const [method, setMethod] = useState(() => query('method'));
    const [from, setFrom] = useState(() => validDate(query('from')));
    const [to, setTo] = useState(() => inclusiveEnd(query('to')));
    const [detail, setDetail] = useState<Detail | null>(null);
    const [queryOrder, setQueryOrder] = useState<Row | null>(null);
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const invalidDates = Boolean((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to));
    const searchOnline = useDebouncedText(onlineSearch.slice(0, 120));
    const searchLedger = useDebouncedText(ledgerSearch.slice(0, 120));
    const online = usePagedData(manager && tab === 'online' ? '/admin/payments/online-orders' : null, { search: searchOnline, status: onlineStatus });
    const candidates = usePagedData(manager && tab === 'refunds' ? '/admin/payments/refund-candidates' : null);
    const refunds = usePagedData(manager && tab === 'refunds' ? '/admin/payments/online-refunds' : null, { review: refundStatus === 'review' ? '1' : '', status: refundStatus === 'review' ? '' : refundStatus });
    const ledger = usePagedData(tab === 'ledger' && !invalidDates ? '/admin/payments' : null, { search: searchLedger, kind, method, from, to: validDate(to) ? plusDays(to, 1) : '' });
    const lastRefresh = useRef(refreshKey);
    useEffect(() => { if (lastRefresh.current === refreshKey)
        return; lastRefresh.current = refreshKey; online.reload(); refunds.reload(); candidates.reload(); ledger.reload(); }, [refreshKey, online.reload, refunds.reload, candidates.reload, ledger.reload]);
    useEffect(() => { const handler = () => { setTab(targetTab(manager)); setKind(query('kind')); setMethod(query('method')); setFrom(validDate(query('from'))); setTo(inclusiveEnd(query('to'))); setRefundStatus(query('review') === '1' ? 'review' : ''); setLedgerSearch(''); }; window.addEventListener('dgh:route-target', handler); return () => window.removeEventListener('dgh:route-target', handler); }, [manager]);
    useEffect(() => { if (!manager && tab !== 'ledger')
        setTab('ledger'); }, [manager, tab]);
    useEffect(() => { if (query('section') === tab)
        document.getElementById(`payment-${tab}`)?.scrollIntoView({ block: 'start' }); }, [tab]);
    const choose = (code: string) => { if (code)
        onSelect(code); };
    const empty = (message?: string) => <div className="finance-empty">
      <Icon name="search" size={25}/>
      <span>{message ?? tr('No records.', 'Chưa có dữ liệu.')}</span>
    </div>;
    const optionList = (values: string[], all: Localized) => [{ value: '', label: t(all) }, ...options(values).map(item => ({ value: item.value, label: item.value === 'PENDING' ? tr('Awaiting payment', 'Chờ thanh toán') : item.value === 'FAILED' ? tr('Failed', 'Thất bại') : t(item.label) }))];
    const reconcile = async () => {
        if (!queryOrder || lock.current || !manager)
            return;
        lock.current = true;
        setBusy(true);
        try {
            const result = await api<Row>(`/admin/payments/online-orders/${pathId(queryOrder.id)}/reconcile`, { method: 'POST', body: {}, silentSuccess: true });
            const updated = obj(result.order);
            setDetail({ kind: 'online', row: { ...queryOrder, ...updated }, result });
            setQueryOrder(null);
            onChanged();
        }
        catch { /* Existing API toast reports failure; no false success. */ }
        finally {
            lock.current = false;
            setBusy(false);
        }
    };
    const tabs: {
        key: Tab;
        label: Localized;
        icon: string;
    }[] = [{ key: 'online', label: L('Online payments', 'Thanh toán trực tuyến'), icon: 'wallet' }, { key: 'refunds', label: L('Refunds', 'Hoàn tiền'), icon: 'refund' }, { key: 'ledger', label: L('Transaction ledger', 'Sổ giao dịch'), icon: 'receipt' }];
    const table = (heads: string[], children: ReactNode, className: string) => <div className="finance-table-scroll">
      <table className={`finance-table ${className}`}>
        <thead><tr>{heads.map((h, i) => <th scope="col" key={i}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>;
    return <div className="finance-workspace">
    {manager && <div className="finance-tabs" aria-label={tr('Payment views', 'Khu vực thanh toán')}>{tabs.map(item => <button key={item.key} type="button" aria-pressed={tab === item.key} className={tab === item.key ? 'active' : ''} onClick={() => setTab(item.key)}>
          <Icon name={item.icon} size={17}/>
          {t(item.label)}
        </button>)}</div>}
    {manager && tab === 'online' && <div id="payment-online">
        <Card title={tr('Online payment orders', 'Lệnh thanh toán trực tuyến')} subtitle={tr('Track provider status and verify exceptions.', 'Theo dõi trạng thái và xác minh ngoại lệ.')}>
      <div className="finance-filters online">
              <SearchBox value={onlineSearch} onChange={setOnlineSearch} placeholder={tr('Reservation, order or transaction reference…', 'Mã đặt phòng, mã lệnh, mã giao dịch…')}/>
              <NativeSelect label={tr('Status', 'Trạng thái')} value={onlineStatus} onChange={e => setOnlineStatus(e.target.value)} choices={optionList(['SUCCEEDED', 'PENDING', 'EXPIRED', 'CANCELLED', 'REVIEW_REQUIRED', 'FAILED'], L('All statuses', 'Tất cả trạng thái'))}/>
            </div>
      <DataState {...online}>
              {online.items.length ? table([tr('Reservation / channel', 'Đặt phòng / kênh'), tr('Amount', 'Số tiền'), tr('Status', 'Trạng thái'), tr('Transaction', 'Mã giao dịch'), tr('Expiry', 'Hết hạn'), tr('Actions', 'Thao tác')], online.items.map(r => <tr key={str(r.id)} {...detailRow(`${tr('View transaction details', 'Xem chi tiết giao dịch')}: ${bookingCode(r)}`, () => setDetail({ kind: 'online', row: r }))}>
                <td>
                  <button type="button" className="finance-code" onClick={() => choose(bookingCode(r))}>{bookingCode(r)}</button>
                  <small>{[r.provider, r.environment, r.channel].map(str).filter(Boolean).join(' · ')}</small>
                </td>
                <td className="finance-number"><strong><Cash value={r.amountVnd}/></strong></td>
                <td><PaymentStatus value={r.status}/></td>
                <td>{str(r.transactionRef) || '—'}</td>
                <td>{stamp(r.expiresAt)}</td>
                <td>
                  <div className="finance-row-actions">{r.provider === 'VNPAY' && <Button variant="secondary" icon="refresh" className={`finance-action ${r.status === 'REVIEW_REQUIRED' ? 'finance-action-danger' : 'finance-action-gold'}`} disabled={online.refreshing || online.refreshFailed} onClick={() => setQueryOrder(r)}>{r.status === 'PENDING' ? tr('Check transaction', 'Kiểm tra giao dịch') : tr('Reconcile', 'Đối soát')}</Button>}</div>
                </td>
              </tr>), 'finance-online-table') : empty()}
              <LedgerPagination {...online.pagination}/>
            </DataState>
    
        </Card>
      </div>}
    {manager && tab === 'refunds' && <div id="payment-refunds" className="finance-refund-grid">
      <Card title={tr('Reservations to review for refund', 'Đặt phòng cần hoàn tiền')} subtitle={tr('Credit balances to review; no refund has been submitted for the remaining amount.', 'Số dư cần xem xét, chưa có lệnh hoàn đang xử lý.')}>
            <DataState {...candidates}>
        {candidates.items.length ? <div className="finance-refund-list">{candidates.items.map(r => <div key={str(r.code)} className="finance-refund-row">
                    <div>
                      <button type="button" className="finance-code" onClick={() => choose(str(r.code))}>{str(r.code)}</button>
                      <small><StatusValue value={r.bookingStatus}/> · {str(r.provider) || tr('Manual payment', 'Thanh toán thủ công')}</small>
                      <strong className="finance-gold"><Cash value={r.amountVnd}/></strong>
                    </div>
                    <Button variant="secondary" icon="refund" className="finance-action finance-action-gold" onClick={() => choose(str(r.code))}>{tr('Process refund', 'Xử lý hoàn tiền')}</Button>
                  </div>)}</div> : empty(tr('No outstanding credit balances to review.', 'Không có số dư cần xem xét hoàn.'))}
              <LedgerPagination {...candidates.pagination}/>
              <p className="finance-muted finance-footnote">{tr('Refund eligibility and limits are verified in the reservation folio.', 'Điều kiện và giới hạn hoàn được xác minh tại công nợ đặt phòng.')}</p>
      
            </DataState>
          </Card>
      <Card title={tr('Online refund requests', 'Yêu cầu hoàn tiền trực tuyến')} subtitle={tr('Track refund requests already sent to the provider.', 'Theo dõi yêu cầu đã khởi tạo qua cổng thanh toán.')}>
            <NativeSelect label={tr('Status', 'Trạng thái')} value={refundStatus} onChange={e => setRefundStatus(e.target.value)} choices={[...optionList(['PROCESSING', 'REVIEW_REQUIRED', 'SUCCEEDED', 'FAILED'], L('All statuses', 'Tất cả trạng thái')), { value: 'review', label: tr('Processing / review required', 'Đang xử lý / cần đối soát') }]}/>
            <DataState {...refunds}>
        {refunds.items.length ? <div className="finance-refund-list">{refunds.items.map(r => <div key={str(r.id)} className="finance-refund-row">
                    <div>
                      <button type="button" className="finance-code" onClick={() => choose(refundCode(r))}>{refundCode(r)}</button>
                      <strong><Cash value={r.amountVnd}/></strong>
                      <small>{stamp(r.createdAt)}</small>
                      <small>{tr('Original', 'GD gốc')}: {str(obj(r.paymentOrder).transactionRef) || '—'} · {tr('Refund', 'Hoàn')}: {str(r.providerRef) || '—'}</small>
                    </div>
                    <div className="finance-refund-controls">
                      <PaymentStatus value={r.status} refund/>
                      <Button variant="secondary" icon={r.status === 'REVIEW_REQUIRED' ? 'refresh' : 'receipt'} className={`finance-action ${r.status === 'REVIEW_REQUIRED' ? 'finance-action-danger' : 'finance-action-info'}`} onClick={() => setDetail({ kind: 'refund', row: r })}>{r.status === 'REVIEW_REQUIRED' ? tr('Check result', 'Kiểm tra kết quả') : tr('View details', 'Xem thông tin')}</Button>
                    </div>
                  </div>)}</div> : empty()}
              <LedgerPagination {...refunds.pagination}/>
      
            </DataState>
          </Card>
    
      </div>}
    {tab === 'ledger' && <div id="payment-ledger">
        <Card title={tr('Transaction ledger', 'Sổ giao dịch')} subtitle={tr('Only recorded collections and refunds.', 'Chỉ giao dịch thu và hoàn đã được ghi nhận.')}>
      <div className="finance-filters ledger">
              <SearchBox value={ledgerSearch} onChange={setLedgerSearch} placeholder={tr('Reservation, reference…', 'Mã đặt phòng, tham chiếu…')}/>
              <NativeSelect label={tr('Kind', 'Loại')} value={kind} onChange={e => setKind(e.target.value)} choices={optionList(['PAYMENT', 'REFUND'], L('All kinds', 'Tất cả loại'))}/>
              <NativeSelect label={tr('Method', 'Phương thức')} value={method} onChange={e => setMethod(e.target.value)} choices={optionList(['CASH', 'BANK_TRANSFER', 'VNPAY', 'MOCK'], L('All methods', 'Mọi phương thức'))}/>
              <TextInput type="date" label={tr('From', 'Từ')} value={from} onChange={e => setFrom(e.target.value)}/>
              <TextInput type="date" label={tr('To (inclusive)', 'Đến (bao gồm)')} value={to} onChange={e => setTo(e.target.value)}/>
            </div>
      {invalidDates ? <p role="alert" className="finance-error">{tr('End date must not precede start date.', 'Ngày kết thúc không được trước ngày bắt đầu.')}</p> : <DataState {...ledger}>
              {ledger.items.length ? table([tr('Reservation', 'Đặt phòng'), tr('Kind', 'Loại'), tr('Method', 'Phương thức'), tr('Amount', 'Số tiền'), tr('Reference', 'Mã tham chiếu'), tr('Time', 'Thời gian')], ledger.items.map((r, i) => <Fragment key={str(r.id)}>
                {(i === 0 || groupDate(r.createdAt) !== groupDate(ledger.items[i - 1].createdAt)) && <tr className="finance-date-group"><td colSpan={6}>{displayDate(groupDate(r.createdAt))}</td></tr>}
                <tr {...detailRow(`${tr('View transaction details', 'Xem chi tiết giao dịch')}: ${bookingCode(r)}`, () => setDetail({ kind: 'ledger', row: r }))}>
                  <td><button type="button" className="finance-code" onClick={() => choose(bookingCode(r))}>{bookingCode(r)}</button></td>
                  <td><PaymentStatus value={r.kind}/></td>
                  <td><StatusValue value={r.method}/></td>
                  <td className={`finance-number ${r.kind === 'REFUND' ? 'finance-negative' : 'finance-positive'}`}>
                    <strong>{r.kind === 'REFUND' ? '−' : '+'}<Cash value={r.amountVnd}/></strong>
                  </td>
                  <td className="finance-reference">{str(r.reference) || '—'}</td>
                  <td>{stamp(r.createdAt)}</td>
                </tr>
              </Fragment>), 'finance-ledger-table') : empty()}
              <LedgerPagination {...ledger.pagination}/>
            </DataState>}
    
        </Card>
      </div>}
    {queryOrder && <Modal title={tr('Verify VNPAY transaction', 'Đối soát giao dịch VNPAY')} onClose={() => { if (!busy)
        setQueryOrder(null); }} footer={<>
              <Button variant="secondary" disabled={busy} onClick={() => setQueryOrder(null)}>{tr('Cancel', 'Hủy')}</Button>
              <Button icon="refresh" disabled={busy} onClick={() => void reconcile()}>{busy ? tr('Checking…', 'Đang kiểm tra…') : tr('Reconcile', 'Đối soát')}</Button>
            </>}>
        <div className="finance-dialog">
              <strong>{bookingCode(queryOrder)}</strong>
              <PaymentStatus value={queryOrder.status}/>
              <strong><Cash value={queryOrder.amountVnd}/></strong>
              <p>{tr('Query VNPAY and record only a verified payment. This does not issue a refund.', 'Truy vấn VNPAY và chỉ ghi nhận thanh toán đã xác minh. Không thực hiện hoàn tiền.')}</p>
            </div>
      </Modal>}
    {detail && (manager || detail.kind === 'ledger') && <DetailDialog detail={detail} close={() => setDetail(null)}/>}
  </div>;
}

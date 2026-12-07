import { useLiveRefresh, useBookingStale, usePeerList } from '../lib/realtime';
import { RemoteSelect, type OptionSource } from '../components/remote-select';
import { pageMeta, type PageControl, type PageResult } from '../lib/pagination';
import { Skeleton, LoadingRegion, TableSkeleton, DetailSkeleton, MetricSkeleton, CalendarSkeleton, PlanSkeleton } from '../components/skeleton';
import { MoneyInput } from '../components/money-input';
import { numericDraftValid } from '../lib/money-input';
import { hotelNow, nextPickerValue, validPickerValue } from '../lib/date-picker';
import { Children, isValidElement, Fragment, useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Card, Empty, Metric, Modal, NativeSelect, SimpleTable, TextArea, TextInput } from '../components/ui';
import { ImageUpload } from '../components/image-upload';
import { DeleteConfirmation } from '../components/delete-confirmation';
import { useAdminAuth } from '../lib/admin-auth';
import { L, formatMoney, type Localized } from '../lib/domain';
import { useLocale } from '../lib/locale';
export type Row = Record<string, unknown>;
export const obj = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
export const rows = (v: unknown): Row[] => Array.isArray(v) ? v.map(obj) : [];
export const str = (v: unknown): string => typeof v === 'string' || typeof v === 'number' ? String(v) : '';
export const num = (v: unknown): number => typeof v === 'number' ? v : Number(v || 0);
export const date = (v: unknown) => str(v).slice(0, 10);
export const displayDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(date(v)) ? date(v).split('-').reverse().join('/') : '—';
export const pathId = (v: unknown) => encodeURIComponent(str(v));
export const today = () => hotelNow().slice(0, 10);
export function plusDays(d: string, n: number) {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
export const statusText: Record<string, Localized> = {
  PENDING: L('Pending hold', 'Đang giữ chỗ'),
  CONFIRMED: L('Confirmed', 'Đã xác nhận'),
  CHECKED_IN: L('Checked in', 'Đã nhận phòng'),
  CHECKED_OUT: L('Checked out', 'Đã trả phòng'),
  CANCELLED: L('Cancelled', 'Đã hủy'),
  NO_SHOW: L('No-show', 'Không đến'),
  EXPIRED: L('Expired', 'Hết hạn'),
  DIRTY: L('Dirty', 'Cần dọn'),
  CLEAN: L('Clean', 'Đã dọn'),
  INSPECTED: L('Inspected', 'Đã kiểm tra'),
  REQUESTED: L('Requested', 'Đã yêu cầu'),
  FULFILLED: L('Fulfilled', 'Đã cung cấp'),
  PAYMENT: L('Payment', 'Thu tiền'),
  REFUND: L('Refund', 'Hoàn tiền'),
  CASH: L('Cash', 'Tiền mặt'),
  BANK_TRANSFER: L('Bank transfer', 'Chuyển khoản'),
  FLEXIBLE: L('Flexible', 'Linh hoạt'),
  NON_REFUNDABLE: L('Non-refundable', 'Không hoàn tiền'),
  AVAILABLE: L('Available', 'Còn trống'),
  MAINTENANCE: L('Maintenance', 'Bảo trì'),
  BLOCKED: L('Not sellable', 'Ngừng bán'),
  PAID: L('Paid', 'Đã thanh toán'),
  UNPAID: L('Unpaid', 'Chưa thanh toán'),
  PARTIALLY_PAID: L('Partially paid', 'Thanh toán một phần'),
  REFUND_PENDING: L('Refund pending', 'Chờ hoàn tiền'),
  REVIEW_REQUIRED: L('Review required', 'Cần đối soát'),
  SUCCEEDED: L('Succeeded', 'Thành công'),
  PROCESSING: L('Processing', 'Đang xử lý'),
  VNPAY: L('VNPAY sandbox', 'VNPAY thử nghiệm'),
  MOCK: L('Mock test', 'Giả lập'),
  REFUNDED: L('Refunded', 'Đã hoàn tiền'),
  PARTIALLY_REFUNDED: L('Partially refunded', 'Hoàn tiền một phần'),
};
export function StatusValue({ value }: {
  value: unknown;
}) {
  const { t } = useLocale();
  return <span>
    {t(statusText[str(value)] ?? str(value)) || '—'}
  </span>;
}
export function Cash({ value }: {
  value: unknown;
}) {
  const { language } = useLocale();
  return <>
    {formatMoney(num(value), language)}
  </>;
}
type DataOptions = { keepPreviousData?: boolean; refreshKey?: number; live?: boolean; cachePaths?: boolean };
export function useData<T>(path: string | null, { keepPreviousData = true, refreshKey = 0, live = true, cachePaths = false }: DataOptions = {}) {
  const { api } = useAdminAuth();
  const [state, setState] = useState<{
    path: string | null;
    requestKey: string;
    data: T | null;
    loading: boolean;
    refreshing: boolean;
    failed: boolean;
    refreshFailed: boolean;
    revision: number;
  }>({ path: null, requestKey: '', data: null, loading: true, refreshing: false, failed: false, refreshFailed: false, revision: 0 });
  const cache = useRef(new Map<string, T>());
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(n => n + 1), []);
  useLiveRefresh(path, reload, live);
  const requestKey = `${version}:${refreshKey}`;
  useEffect(() => {
    let active = true;
    if (!path) {
      setState(previous => ({ ...previous, path, requestKey, data: null, loading: false, refreshing: false, failed: false, refreshFailed: false }));
      return;
    }
    setState(previous => {
      const cached = keepPreviousData && previous.path === path ? previous.data : cachePaths ? cache.current.get(path) ?? null : null;
      const retain = cached !== null;
      return { ...previous, path, requestKey, data: cached, loading: !retain, refreshing: retain, failed: false, refreshFailed: false };
    });
    api<T>(path, keepPreviousData ? { silentError: true } : undefined).then(data => {
      if (active) {
        if (cachePaths) { cache.current.delete(path); cache.current.set(path, data); if (cache.current.size > 24) cache.current.delete(cache.current.keys().next().value!); }
        setState(previous => ({ path, requestKey, data, loading: false, refreshing: false, failed: false, refreshFailed: false, revision: previous.revision + 1 }));
      }
    }).catch(() => {
      if (active)
        setState(previous => {
          const retain = keepPreviousData && previous.path === path && previous.data !== null;
          return { ...previous, path, requestKey, data: retain ? previous.data : null, loading: false, refreshing: false, failed: !retain, refreshFailed: retain };
        });
    });
    return () => { active = false; };
  }, [api, path, requestKey, keepPreviousData, cachePaths]);
  const samePath = state.path === path;
  const cached = !samePath && cachePaths && path ? cache.current.get(path) ?? null : null;
  const retained = samePath && keepPreviousData && state.data !== null;
  const pending = samePath && state.requestKey !== requestKey;
  return {
    ...(samePath ? state : { path, requestKey, data: cached, loading: Boolean(path) && cached === null, refreshing: cached !== null, failed: false, refreshFailed: false, revision: state.revision }),
    loading: Boolean(path) && (!samePath ? cached === null : state.loading || (pending && !retained)),
    refreshing: Boolean(path) && (samePath ? state.refreshing || (pending && retained) : cached !== null),
    reload,
  };
}
// Keep server page state outside DataState so loading, refresh, and mutations do not reset it.
export function useDebouncedText(value: string, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
export function usePagedData(path: string | null, filters: Record<string, string> = {}, { initialPageSize = 5, keepPreviousData = true, cachePaths = false }: { initialPageSize?: number; keepPreviousData?: boolean; cachePaths?: boolean } = {}) {
  const filterKey = new URLSearchParams(filters).toString();
  const [selection, setSelection] = useState({ page: 1, pageSize: initialPageSize, filterKey });
  const page = selection.filterKey === filterKey ? selection.page : 1;
  const params = new URLSearchParams(filterKey);
  params.set('page', String(page));
  params.set('pageSize', String(selection.pageSize));
  const d = useData<PageResult<Row> & { counts?: Record<string, number>; nextBoundaryAt?: string | null; date?: string }>(path ? `${path}?${params}` : null, { keepPreviousData, cachePaths });
  const meta = d.data?.pagination ?? pageMeta(0, 1, selection.pageSize);
  useEffect(() => {
    if (selection.filterKey !== filterKey || (d.data && page !== meta.page)) {
      setSelection(previous => ({ ...previous, page: d.data ? meta.page : 1, filterKey }));
    }
  }, [filterKey, selection.filterKey, d.data, page, meta.page]);
  const pagination: PageControl = {
    ...meta,
    onPage: next => setSelection(previous => ({ ...previous, page: next, filterKey })),
    onPageSize: pageSize => setSelection({ page: 1, pageSize, filterKey }),
  };
  return { ...d, failed: d.failed || Boolean(d.data && !d.data.pagination), pagination, items: rows(d.data?.items), pageSize: selection.pageSize };
}
export function DataState({ loading, failed, reload, children, shape }: {
  shape?: 'plans' | 'calendar' | 'folio';
  loading: boolean;
  failed: boolean;
  reload: () => void;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return loading ? <LoadingRegion className="skeleton-stack">{shape === 'plans' ? <PlanSkeleton /> : shape === 'calendar' ? <CalendarSkeleton /> : shape === 'folio' ? <><MetricSkeleton labels={[t(L('Due', 'Phải thu')), t(L('Net received', 'Đã thu ròng')), t(L('Balance', 'Còn phải thu'))]} /><TableSkeleton columns={[{ key: 'service', title: t(L('Service', 'Dịch vụ')) }, { key: 'quantity', title: t(L('Quantity', 'Số lượng')) }, { key: 'total', title: t(L('Total', 'Tổng')) }, { key: 'status', title: t(L('Status', 'Trạng thái')) }, { key: 'actions', title: t(L('Actions', 'Thao tác')) }]} count={3} /><TableSkeleton columns={[{ key: 'adjustment', title: t(L('Adjustment', 'Điều chỉnh')) }, { key: 'reason', title: t(L('Reason', 'Lý do')) }, { key: 'date', title: t(L('Date', 'Ngày')) }]} count={2} /></> : <DataPreview nodes={children} />}</LoadingRegion> : failed ? <Card>
    <p role="alert">
      {t(L('Unable to load data.', 'Không thể tải dữ liệu.'))}
    </p>
    <Button variant="secondary" onClick={reload}>
      {t(L('Retry', 'Thử lại'))}
    </Button>
  </Card> : <>
    {children}
  </>;
}
type Col = {
  key: string;
  label: Localized;
  render?: (r: Row) => ReactNode;
};
export const col = (key: string, en: string, vi: string, render?: Col['render']): Col => ({ key, label: L(en, vi), render });
export function Table({ data, columns, pagination, pinnedFirst = false, resetKey = '' }: {
  data: Row[];
  columns: Col[];
  pagination?: PageControl;
  pinnedFirst?: boolean;
  resetKey?: string;
}) {
  const { t } = useLocale();
  return <SimpleTable rows={data} pagination={pagination} pinnedFirst={pinnedFirst} resetKey={resetKey} columns={columns.map(c => ({ key: c.key, title: t(c.label), render: c.render }))} empty={t(L('No records.', 'Chưa có dữ liệu.'))} />;
}
// Reuse declared table columns and metric labels, without rendering live rows or actions.
function DataPreview({ nodes }: { nodes: ReactNode }) {
  const { t } = useLocale();
  const elements = Children.toArray(nodes).filter(isValidElement);
  if (!elements.length) return <div className="skeleton-stack"><Skeleton className="skeleton-title" width="35%" /><Skeleton /><Skeleton width="75%" /></div>;
  return <>{elements.map((node, index) => {
    const p = node.props as { children?: ReactNode; className?: string; title?: ReactNode; label?: ReactNode; action?: ReactNode; subtitle?: ReactNode; columns?: Col[]; icon?: string; pagination?: PageControl; pinnedFirst?: boolean; };
    const key = node.key ?? index;
    if (node.type === Fragment) return <DataPreview key={key} nodes={p.children} />;
    if (node.type === Table && p.columns) return <TableSkeleton key={key} count={p.pagination?.pageSize} pinnedFirst={p.pinnedFirst} columns={p.columns.map(c => ({ key: c.key, title: t(c.label) }))} calendar={p.columns.length > 1 && p.columns.slice(1).every(c => /^\d{4}-\d{2}-\d{2}$/.test(c.key))} />;
    if (node.type === Card) return <Card key={key} title={p.title} subtitle={p.subtitle} action={p.action ? <Skeleton className="skeleton-field" width="110px" /> : undefined}><div className="skeleton-stack"><DataPreview nodes={p.children} /></div></Card>;
    if (node.type === Metric) return <Metric key={key} label={p.label} icon={p.icon} value={<Skeleton className="skeleton-value" />} />;
    if (p.className === 'live-details' || p.className === 'pricing-summary') {
      const labels = Children.toArray(p.children).filter(isValidElement).map(child => {
        const children = (child.props as { children?: ReactNode }).children;
        const first = Children.toArray(children).find(isValidElement);
        return first?.type === 'span' ? (first.props as { children?: ReactNode }).children : null;
      });
      return <DetailSkeleton key={key} labels={labels.length ? labels : Array.from({ length: 3 }, () => null)} />;
    }
    if (p.className?.includes('metric-grid')) return <div key={key} className={p.className}><DataPreview nodes={p.children} /></div>;
    if (p.className?.includes('table-toolbar') || p.className?.includes('compact-tabs') || p.className?.includes('pricing-calendar-toolbar')) return <div key={key} className="skeleton-actions"><Skeleton className="skeleton-field" width="45%" /><Skeleton className="skeleton-field" width="25%" /></div>;
    if (p.className?.includes('pricing-calendar')) return <CalendarSkeleton key={key} />;
    return <div key={key} className="skeleton-stack"><Skeleton width="75%" /><Skeleton width="90%" /></div>;
  })}</>;
}
export type Field = {
  key: string;
  label: Localized;
  kind?: 'text' | 'promotion-code' | 'number' | 'money' | 'date' | 'datetime-local' | 'email' | 'textarea' | 'select' | 'check' | 'images' | 'service-image';
  initial?: string | number | boolean;
  required?: boolean;
  min?: number;
  minDate?: string;
  maxDate?: string;
  max?: number;
  maxLength?: number;
  visibleWhen?: { key: string; value: string };
  optionSource?: OptionSource;
  choices?: {
    value: string;
    label: Localized | string;
  }[];
};
export const field = (key: string, en: string, vi: string, props: Omit<Field, 'key' | 'label'> = {}): Field => ({ key, label: L(en, vi), ...props });
export const options = (values: string[]) => values.map(value => ({ value, label: statusText[value] ?? value }));
export type Values = Record<string, string | number | boolean>;
export type Action = {
  bookingCode?: string;
  presenceOperation?: string;
  title: Localized;
  fields: Field[];
  run: (v: Values, requestId: string) => Promise<unknown>;
  detail?: Localized;
  inclusiveEnd?: boolean;
  pricingPreview?: boolean;
  deleteTarget?: Localized | string;
  danger?: boolean;
  confirmLabel?: Localized;
  renderEditor?: (context: {
    fields: Field[];
    values: Values;
    renderField: (field: Field) => ReactNode;
    busy: boolean;
  }) => ReactNode;
};
export function createDeleteAction({ title, target, run }: {
  title: Localized;
  target: Localized | string;
  run: () => Promise<unknown>;
}): Action {
  return {
    title,
    deleteTarget: target,
    fields: [],
    danger: true,
    confirmLabel: L('Delete', 'Xóa'),
    run,
  };
}
export function useAction(reload: () => void) {
  const [action, setAction] = useState<Action | null>(null);
  return {
    actionState: action, open: setAction, dialog: action ? <ActionDialog key={action.title.en} action={action} onClose={() => setAction(null)} onDone={() => {
      setAction(null);
      reload();
    }} /> : null
  };
}
function ActionDialog({ action, onClose, onDone }: {
  action: Action;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useLocale();
  const { notify, api } = useAdminAuth();
  const formId = useId();
  const modalPeers = usePeerList(action.bookingCode ?? '');
  const liveRevision = useBookingStale(action.bookingCode ?? '');
  const [reviewedRevision, setReviewedRevision] = useState(0);
  const changed = liveRevision !== reviewedRevision;
  const financial = ['payment', 'refund'].includes(action.presenceOperation ?? '');
  const [values, setValues] = useState<Values>(() => Object.fromEntries(action.fields.map(f => [f.key, f.initial ?? (f.kind === 'check' ? false : '')])));
  const visibleFields = action.fields.filter(f => !f.visibleWhen || values[f.visibleWhen.key] === f.visibleWhen.value);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const lock = useRef(false);
  const requestId = useRef('');
  const lastPayload = useRef('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current || changed)
      return;
    for (const f of visibleFields) {
      const v = values[f.key];
      if (f.required !== false && (f.kind === 'check' ? v !== true : !String(v).trim())) {
        notify(t(L('Please complete all required fields.', 'Vui lòng điền đầy đủ trường bắt buộc.')), true);
        return;
      }
      if ((f.kind === 'date' || f.kind === 'datetime-local') && v !== '' && !validPickerValue(str(v), f.kind === 'datetime-local')) {
        notify(t(L('Invalid date or time.', 'Ngày hoặc giờ không hợp lệ.')), true);
        return;
      }
      if ((f.kind === 'date' || f.kind === 'datetime-local') && v !== '' && ((f.minDate && str(v) < f.minDate) || (f.maxDate && str(v) > f.maxDate))) {
        notify(t(L('Date or time is outside the allowed range.', 'Ngày giờ nằm ngoài phạm vi cho phép.')), true);
        return;
      }
      if (f.kind === 'promotion-code' && str(v).trim() && !/^[A-Z0-9_-]{3,32}$/.test(str(v).trim().toUpperCase())) {
        notify(t(L('Use 3–32 letters, numbers, hyphens or underscores for the promotion code.', 'Mã ưu đãi gồm 3–32 chữ cái, chữ số, dấu gạch ngang hoặc gạch dưới.')), true);
        return;
      }
      if ((f.kind === 'money' && v !== '' && !numericDraftValid(String(v), f.min ?? 0, f.max ?? 2000000000)) || (f.kind === 'number' && v !== '' && (!Number.isSafeInteger(Number(v)) || Number(v) < (f.min ?? 0) || Number(v) > (f.max ?? 2000000000)))) {
        notify(t(L('Invalid numeric value.', 'Giá trị số không hợp lệ.')), true);
        return;
      }
    }
    for (const [start, end] of [['startDate', 'endDate'], ['checkIn', 'checkOut'], ['startsAt', 'endsAt']]) {
      if (values[start] && values[end] && (action.inclusiveEnd && start === 'startDate' ? str(values[end]) < str(values[start]) : str(values[end]) <= str(values[start]))) {
        notify(t(L('The end date and time must be after the start.', 'Ngày giờ kết thúc phải sau ngày giờ bắt đầu.')), true);
        return;
      }
    }
    if (action.pricingPreview && (str(values.startDate) < today() || (Date.parse(str(values.endDate)) - Date.parse(str(values.startDate))) / 86400000 >= 366)) {
      notify(t(L('Select 1–366 days from today onwards.', 'Chọn từ 1–366 ngày, bắt đầu từ hôm nay.')), true);
      return;
    }
    const payload = JSON.stringify(values);
    if (lastPayload.current !== payload) {
      requestId.current = crypto.randomUUID();
      lastPayload.current = payload;
    }
    lock.current = true;
    setBusy(true);
    try {
      await action.run(values, requestId.current);
      onDone();
    }
    catch { /* API toast already emitted. */ }
    finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const upload = async (key: string, files: File[]) => {
    if (lock.current || !files.length)
      return;
    const single = action.fields.find(f => f.key === key)?.kind === 'service-image';
    const urls = str(values[key]).split('\n').filter(Boolean);
    if (single ? files.length !== 1 : urls.length + files.length > 10) {
      notify(t(single ? L('Select one service image.', 'Chọn một ảnh dịch vụ.') : L('Maximum 10 room photos.', 'Tối đa 10 ảnh phòng.')), true);
      return;
    }
    if (files.some(file => file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
      notify(t(L('Choose JPEG, PNG or WebP images up to 5 MB.', 'Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MB.')), true);
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      for (const file of files) {
        const body = new FormData();
        body.append('file', file);
        const result = await api<{
          url: string;
        }>(single ? '/admin/promotions/services/images' : '/admin/room-types/images', { method: 'POST', body });
        setValues(previous => ({ ...previous, [key]: single ? result.url : [...str(previous[key]).split('\n').filter(Boolean), result.url].join('\n') }));
      }
    }
    finally {
      // Successful uploads remain in the draft even if a later file fails.
      lock.current = false;
      setBusy(false);
    }
  };
  const change = (k: string, v: string | number | boolean) => setValues(old => ({ ...old, [k]: v }));
  const renderField = (f: Field, dateMinimum?: string) => {
    const label = t(f.label);
    const value = values[f.key];
    if (f.kind === 'money') {
      return <MoneyInput key={f.key} label={label} value={str(value)} required={f.required !== false} signed={(f.min ?? 0) < 0} disabled={busy} onValueChange={raw => change(f.key, raw)} />;
    }
    if (f.kind === 'promotion-code')
      return <div key={f.key} className="promotion-code-field">
        <div className="promotion-code-row">
          <TextInput label={label} value={str(value)} maxLength={f.maxLength} disabled={busy || generating} onChange={event => change(f.key, event.target.value.toUpperCase())} />
          <Button type="button" variant="secondary" icon="refresh" disabled={busy || generating} onClick={async () => {
            if (lock.current)
              return;
            lock.current = true;
            setGenerating(true);
            try {
              const result = await api<{
                code: string;
              }>('/admin/promotions/generate-code', { method: 'POST', silentSuccess: true });
              change(f.key, result.code);
            }
            catch { /* API error toast already emitted. */ }
            finally {
              lock.current = false;
              setGenerating(false);
            }
          }}>{t(generating ? L('Generating…', 'Đang tạo…') : L('Generate', 'Tạo mã'))}</Button>
        </div>
        <p className="field-help">{t(L('Enter a code, generate one, or leave blank to generate on save.', 'Nhập mã, tạo mã hoặc để trống để hệ thống tự sinh khi lưu.'))}</p>
      </div>;
    return (f.kind === 'images' || f.kind === 'service-image') ? (<ImageUpload multiple={f.kind === 'images'} key={f.key} label={label} images={str(value).split('\n').filter(Boolean)} busy={busy} onFiles={files => upload(f.key, files)} onImagesChange={images => change(f.key, images.join('\n'))} onInvalid={message => notify(message, true)} />) : f.kind === 'check' ? <label className="live-check" key={f.key}>
      <input type="checkbox" checked={Boolean(value)} onChange={e => change(f.key, e.target.checked)} />
      {label}
    </label> : f.kind === 'select' ? (f.optionSource ? <RemoteSelect key={f.key} source={f.optionSource} label={label} value={str(value)} choices={(f.choices ?? []).map(c => ({ value: c.value, label: t(c.label) }))} onChange={e => change(f.key, e.target.value)} /> : <NativeSelect key={f.key} label={label} value={str(value)} choices={(f.choices ?? []).map(c => ({ value: c.value, label: t(c.label) }))} onChange={e => change(f.key, e.target.value)} />) : f.kind === 'textarea' ? <TextArea key={f.key} label={label} value={str(value)} maxLength={f.maxLength} required={f.required !== false} onChange={e => change(f.key, e.target.value)} /> : <TextInput key={f.key} label={label} type={f.kind ?? 'text'} value={str(value)} required={f.required !== false} min={dateMinimum ?? f.minDate ?? f.min} max={f.maxDate ?? f.max} maxLength={f.maxLength} step={f.kind === 'number' ? 1 : undefined} onChange={e => change(f.key, e.target.value)} />;
  };
  const pairs: Record<string, string> = { startDate: 'endDate', checkIn: 'checkOut', startsAt: 'endsAt' };
  const renderedFields: ReactNode[] = [];
  for (let i = 0; i < visibleFields.length; i++) {
    const f = visibleFields[i];
    const next = visibleFields[i + 1];
    if (next && pairs[f.key] === next.key && f.kind === next.kind && (f.kind === 'date' || f.kind === 'datetime-local')) {
      renderedFields.push(<div key={f.key} className="picker-pair"><div className="picker-pair-grid">{renderField(f)}{renderField(next, action.inclusiveEnd && f.key === 'startDate' ? str(values[f.key]) : nextPickerValue(str(values[f.key]), f.kind === 'datetime-local'))}</div></div>);
      i++;
    }
    else
      renderedFields.push(renderField(f));
  }
  const editorFooter = action.renderEditor ? <>
    <Button type="button" variant="secondary" disabled={busy || generating} onClick={onClose}>
      {t(L('Cancel', 'Hủy'))}
    </Button>
    <Button type="submit" form={formId} icon="check" variant={action.danger ? 'danger' : 'primary'} disabled={busy || generating || changed}>
      {t(busy ? L('Processing…', 'Đang xử lý…') : action.confirmLabel ?? L('Confirm', 'Xác nhận'))}
    </Button>
  </> : undefined;
  return <Modal footer={editorFooter} title={t(action.title)} width={action.confirmLabel || action.fields.length === 0 ? "md" : "lg"} onClose={() => {
    if (!lock.current)
      onClose();
  }}>
    <form id={formId} className="live-form" onSubmit={submit}>
      {action.deleteTarget !== undefined && <DeleteConfirmation target={action.deleteTarget} />}
      {action.deleteTarget === undefined && (action.detail || action.fields.length === 0) && <p className="action-description">
        {t(action.detail ?? L(`Confirm: ${action.title.en.toLowerCase()}.`, `Xác nhận: ${action.title.vi.toLowerCase()}.`))}
      </p>}
      {!!modalPeers.length && <div className="live-change-warning">{t(L('Other staff are working on this reservation.', 'Nhân viên khác đang thao tác trên đặt phòng này.'))} {modalPeers.map(peer => peer.name).join(', ')}</div>}
      {changed && <div className="live-change-warning" role="alert">{t(L('This reservation changed while you were editing. Check the updated details before continuing.', 'Đặt phòng đã thay đổi trong lúc thao tác. Kiểm tra thông tin mới trước khi tiếp tục.'))}<Button type="button" variant="secondary" onClick={() => financial ? onClose() : setReviewedRevision(liveRevision)}>{t(financial ? L('Close and reopen with current balance', 'Đóng và mở lại theo số dư mới') : L('I reviewed the change', 'Đã kiểm tra thay đổi'))}</Button></div>}
      {action.renderEditor ? action.renderEditor({ fields: visibleFields, values, renderField, busy: busy || generating }) : renderedFields}
      {action.pricingPreview && <div className="pricing-preview"><strong>{t(L('Rate preview', 'Xem trước giá'))}</strong><span>{t(L('Applicable days', 'Số ngày áp dụng'))}: {Math.max(0, Math.floor((Date.parse(str(values.endDate)) - Date.parse(str(values.startDate))) / 86400000) + 1) || 0}</span><span>{t(L('Nightly rate', 'Giá mỗi đêm'))}: <Cash value={values.amountVnd} /></span></div>}
      {!action.renderEditor && <div className="live-actions">
        <Button type="button" variant="secondary" disabled={busy || generating} onClick={onClose}>
          {t(L('Cancel', 'Hủy'))}
        </Button>
        <Button type="submit" variant={action.danger ? 'danger' : 'primary'} disabled={busy || generating || changed}>
          {t(busy ? L('Processing…', 'Đang xử lý…') : action.confirmLabel ?? L('Confirm', 'Xác nhận'))}
        </Button>
      </div>}
    </form>
  </Modal>;
}
export function RowActions({ children }: {
  children: ReactNode;
}) {
  return <div className="live-actions">
    {children}
  </div>;
}

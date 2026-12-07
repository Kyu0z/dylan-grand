import { useEffect, useState, type ReactNode } from 'react';
import { Badge, Button, Card, Empty, Icon, IconAction, NativeSelect, SearchBox } from '../components/ui';
import { LedgerPagination } from '../components/ledger-pagination';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { displayPickerValue, hotelNow, nextPickerValue, validPickerValue } from '../lib/date-picker';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { pageMeta } from '../lib/pagination';
import { Cash, num, rows, str, type Field, type Row, type Values, type useData } from './business-ui';
import './commercial-studio.css';

type OfferStatus = 'active' | 'upcoming' | 'expired' | 'exhausted' | 'off' | 'unknown';
type SectionKind = 'offers' | 'services';
const offerLabels = {
  active: L('Effective', 'Đang hiệu lực'),
  upcoming: L('Upcoming', 'Sắp áp dụng'),
  expired: L('Expired', 'Hết hạn'),
  exhausted: L('Fully redeemed', 'Hết lượt'),
  off: L('Inactive', 'Tắt hoạt động'),
  unknown: L('Invalid validity period', 'Thời gian không hợp lệ'),
};
const offerTones = { active: 'success', upcoming: 'info', expired: 'danger', exhausted: 'warning', off: 'neutral', unknown: 'warning' } as const;

// Keep these boundaries in sync with the booking service. The API remains authoritative.
export function promotionStatus(row: Row, now: number): OfferStatus {
  if (!row.isActive) return 'off';
  const start = Date.parse(str(row.startsAt));
  const end = Date.parse(str(row.endsAt));
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return 'unknown';
  if (now >= end) return 'expired';
  if (now < start) return 'upcoming';
  if (num(row.usageCount) >= num(row.usageLimit)) return 'exhausted';
  return 'active';
}

export function filterCommercial(items: Row[], kind: SectionKind, search: string, status: string, now: number) {
  const query = search.trim().toLocaleLowerCase();
  return items.filter(item => {
    const fields = kind === 'offers' ? [item.code] : [item.code, item.name, item.nameVi, item.unit, item.unitVi];
    const effective = kind === 'offers' ? promotionStatus(item, now) : item.isActive ? 'active' : 'off';
    return (status === 'all' || effective === status) && (!query || fields.some(value => str(value).toLocaleLowerCase().includes(query)));
  });
}

export function usageProgress(used: number, limit: number) {
  return Number.isFinite(used) && Number.isFinite(limit) && limit > 0 ? Math.min(100, Math.max(0, used / limit * 100)) : 0;
}

function OfferBadge({ row, now }: { row: Row; now: number }) {
  const { t } = useLocale();
  const status = promotionStatus(row, now);
  return <Badge tone={offerTones[status]}>{t(offerLabels[status])}</Badge>;
}

function ServiceBadge({ active }: { active: boolean }) {
  const { t } = useLocale();
  return <Badge tone={active ? 'success' : 'neutral'}>{t(active ? L('Active', 'Hoạt động') : L('Inactive', 'Tắt hoạt động'))}</Badge>;
}

function stamp(value: unknown) {
  const date = new Date(str(value));
  return Number.isFinite(date.valueOf()) ? displayPickerValue(hotelNow(date), true) : '—';
}

function Usage({ used, limit }: { used: number; limit: number }) {
  const { t } = useLocale();
  return <div className="commercial-usage">
    <div><span>{t(L('Usage', 'Lượt sử dụng'))}</span><strong>{used} / {limit}</strong></div>
    <div className="commercial-progress" role="progressbar" aria-label={t(L('Redemption limit used', 'Tỷ lệ lượt đã sử dụng'))} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(usageProgress(used, limit))}>
      <span style={{ width: `${usageProgress(used, limit)}%` }} />
    </div>
  </div>;
}

function ServicePhoto({ src, name, eager = false }: { src: string; name: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  const { t } = useLocale();
  return <div className="commercial-photo">
    {src && !failed ? <img src={src} alt={name} loading={eager ? 'eager' : 'lazy'} onError={() => setFailed(true)} /> : <div className="commercial-photo-empty"><Icon name="image" size={24} /><span>{t(L('No image', 'Chưa có ảnh'))}</span></div>}
  </div>;
}

function TicketStub({ discount }: { discount: unknown }) {
  const { t } = useLocale();
  return <div className="commercial-ticket-stub"><span>{t(L('OFFER', 'ƯU ĐÃI'))}</span><strong>{str(discount).trim() || '—'}{str(discount).trim() && '%'}</strong><Icon name="tag" size={20} /></div>;
}

function RecordActions({ name, onEdit, onDelete, deleteDisabled }: { name: string; onEdit: () => void; onDelete: () => void; deleteDisabled: boolean }) {
  const { t } = useLocale();
  return <div className="commercial-record-actions">
    <IconAction name="edit" label={`${t(L('Edit', 'Chỉnh sửa'))} ${name}`} onClick={onEdit} />
    {deleteDisabled ? <button type="button" className="icon-btn commercial-delete-disabled" disabled aria-label={t(L('Cannot delete a used promotion', 'Không thể xóa ưu đãi đã sử dụng'))} title={t(L('Cannot delete a used promotion', 'Không thể xóa ưu đãi đã sử dụng'))}><Icon name="trash" /></button> : <IconAction name="trash" danger label={`${t(L('Delete', 'Xóa'))} ${name}`} onClick={onDelete} />}
  </div>;
}

type SectionProps = {
  kind: SectionKind;
  items: Row[];
  manager: boolean;
  locked: boolean;
  onAdd: () => void;
  onEdit: (row: Row) => void;
  onDelete: (row: Row) => void;
};
function CommercialSection({ kind, items, manager, locked, onAdd, onEdit, onDelete }: SectionProps) {
  const { t, language } = useLocale();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [now, setNow] = useState(Date.now);
  const offers = kind === 'offers';
  useEffect(() => {
    if (!offers) return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [offers]);
  const filtered = filterCommercial(items, kind, search, status, now);
  const meta = pageMeta(filtered.length, page, pageSize);
  const visible = filtered.slice((meta.page - 1) * pageSize, meta.page * pageSize);
  useEffect(() => { if (page !== meta.page) setPage(meta.page); }, [page, meta.page]);
  const choices = [{ value: 'all', label: t(L('All statuses', 'Tất cả trạng thái')) }, ...(offers ? Object.entries(offerLabels).map(([value, label]) => ({ value, label: t(label) })) : [{ value: 'active', label: t(L('Active', 'Hoạt động')) }, { value: 'off', label: t(L('Inactive', 'Tắt hoạt động')) }])];
  return <Card className="commercial-section">
    <header className="commercial-heading"><div><span className="commercial-eyebrow">{offers ? '01 / ' + t(L('OFFER MANAGEMENT', 'QUẢN LÝ ƯU ĐÃI')) : '02 / ' + t(L('EXPERIENCE CATALOG', 'DANH MỤC TRẢI NGHIỆM'))}</span><h2>{t(offers ? L('Promotion codes', 'Mã ưu đãi') : L('Extra services', 'Dịch vụ bổ sung'))}</h2></div>{manager && <Button type="button" icon="plus" disabled={locked} onClick={onAdd}>{t(offers ? L('Add promotion', 'Thêm ưu đãi') : L('Add service', 'Thêm dịch vụ'))}</Button>}</header>
    <div className="commercial-filters">
      <SearchBox value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder={t(offers ? L('Search promotion code…', 'Tìm mã ưu đãi…') : L('Search service name or code…', 'Tìm tên hoặc mã dịch vụ…'))} />
      <NativeSelect label={t(L('Status', 'Trạng thái'))} value={status} choices={choices} onChange={e => { setStatus(e.target.value); setPage(1); }} />
      <Button type="button" variant="secondary" disabled={!search && status === 'all'} onClick={() => { setSearch(''); setStatus('all'); setPage(1); }}>{t(L('Clear filter', 'Bỏ lọc'))}</Button>
    </div>
    <div className="commercial-list">
      {!visible.length && <Empty message={t(L('No matching records.', 'Không có dữ liệu phù hợp.'))} />}
      {visible.map(row => {
        const code = str(row.code);
        const name = (language === 'vi' ? str(row.nameVi) : str(row.name)) || str(row.name) || code;
        const alternate = language === 'vi' ? str(row.name) : str(row.nameVi);
        const unit = (language === 'vi' ? str(row.unitVi) : str(row.unit)) || str(row.unit);
        const alternateUnit = language === 'vi' ? str(row.unit) : str(row.unitVi);
        const actions = manager && !locked && <RecordActions name={offers ? code : name} onEdit={() => onEdit(row)} onDelete={() => onDelete(row)} deleteDisabled={offers && num(row.usageCount) > 0} />;
        return offers ? <article className="commercial-ticket" key={code}>
          <TicketStub discount={row.discountPercent} />
          <div className="commercial-ticket-body">
            <div className="commercial-record-top"><h3>{code}</h3><OfferBadge row={row} now={now} /></div>
            <div className="commercial-validity"><Icon name="calendar" size={17} /><div><span>{t(L('Start (UTC+7)', 'Bắt đầu (UTC+7)'))}</span><strong>{stamp(row.startsAt)}</strong></div><div><span>{t(L('End (UTC+7)', 'Kết thúc (UTC+7)'))}</span><strong>{stamp(row.endsAt)}</strong></div></div>
            <div className="commercial-record-bottom"><Usage used={num(row.usageCount)} limit={num(row.usageLimit)} /><span className="commercial-config-status">{t(row.isActive ? L('Enabled', 'Bật hoạt động') : L('Disabled', 'Tắt hoạt động'))}</span></div>
          </div>{actions}
        </article> : <article className="commercial-service" key={code}>
          <ServicePhoto key={str(row.imageUrl)} src={str(row.imageUrl)} name={name} />
          <div className="commercial-service-name"><span className="commercial-code">{code}</span><h3>{name}</h3>{alternate && alternate !== name && <p>{alternate}</p>}<ServiceBadge active={Boolean(row.isActive)} /></div>
          <div className="commercial-service-price"><strong><Cash value={row.priceVnd} /></strong><span>{unit}</span>{alternateUnit && alternateUnit !== unit && <small>{alternateUnit}</small>}</div>{actions}
        </article>;
      })}
    </div>
    <LedgerPagination {...meta} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(1); }} />
  </Card>;
}

type StudioProps = {
  data: ReturnType<typeof useData<Row>>;
  manager: boolean;
  onAddOffer: () => void;
  onEditOffer: (row: Row) => void;
  onAddService: () => void;
  onEditService: (row: Row) => void;
  onDelete: (row: Row, service: boolean) => void;
};
export function CommercialStudio({ data, manager, onAddOffer, onEditOffer, onAddService, onEditService, onDelete }: StudioProps) {
  const { t } = useLocale();
  if (data.loading) return <LoadingRegion className="commercial-studio">{['offers', 'services'].map(key => <Card key={key}><div className="skeleton-stack"><Skeleton width="30%" /><Skeleton className="commercial-skeleton" /><Skeleton className="commercial-skeleton" /></div></Card>)}</LoadingRegion>;
  if (data.failed) return <Card><p role="alert">{t(L('Unable to load data.', 'Không thể tải dữ liệu.'))}</p><Button variant="secondary" onClick={data.reload}>{t(L('Retry', 'Thử lại'))}</Button></Card>;
  const locked = data.refreshing || data.refreshFailed;
  return <div className="commercial-studio" aria-busy={data.refreshing}>
    {data.refreshFailed && <Card><p role="alert">{t(L('Refresh failed. Showing the last loaded data.', 'Tải lại thất bại. Đang hiển thị dữ liệu đã tải trước đó.'))}</p><Button variant="secondary" onClick={data.reload}>{t(L('Retry', 'Thử lại'))}</Button></Card>}
    <CommercialSection kind="offers" items={rows(data.data?.promotions)} manager={manager} locked={locked} onAdd={onAddOffer} onEdit={onEditOffer} onDelete={row => onDelete(row, false)} />
    <CommercialSection kind="services" items={rows(data.data?.extraServices)} manager={manager} locked={locked} onAdd={onAddService} onEdit={onEditService} onDelete={row => onDelete(row, true)} />
  </div>;
}

type EditorProps = { record?: Row; fields: Field[]; values: Values; renderField: (field: Field) => ReactNode; busy: boolean };
function EditorSection({ index, title, children }: { index: string; title: string; children: ReactNode }) {
  return <section className="commercial-editor-section"><h3><span>{index}</span>{title}</h3>{children}</section>;
}
function EditorFields({ fields, renderField, keys, wide = [], values }: Pick<EditorProps, 'fields' | 'renderField' | 'values'> & { keys: string[]; wide?: string[] }) {
  return <div className="commercial-editor-fields">{keys.flatMap(key => fields.filter(field => field.key === key)).map(field => <div key={field.key} className={wide.includes(field.key) ? 'commercial-field-wide' : ''}>{renderField(field.key === 'endsAt' ? { ...field, minDate: nextPickerValue(str(values.startsAt), true) } : field)}</div>)}</div>;
}
function draftInstant(value: unknown) {
  return validPickerValue(str(value), true) ? new Date(`${str(value)}+07:00`).toISOString() : '';
}
export function VoucherEditor({ record, fields, values, renderField, busy }: EditorProps) {
  const { t } = useLocale();
  const fieldProps = { fields, renderField, values };
  const draft = { ...values, startsAt: draftInstant(values.startsAt), endsAt: draftInstant(values.endsAt), usageCount: num(record?.usageCount) };
  const complete = Boolean(draft.startsAt && draft.endsAt) && num(values.discountPercent) >= 1 && num(values.discountPercent) <= 30 && num(values.usageLimit) >= Math.max(1, draft.usageCount);
  return <fieldset disabled={busy} className="commercial-editor voucher-editor">
    <div className="commercial-editor-main">
      <EditorSection index="01" title={t(L('Offer identity', 'Thông tin ưu đãi'))}>
        {record && <div className="commercial-readonly-code"><Icon name="lock" size={16} /><span>{str(record.code)}</span></div>}
        <EditorFields {...fieldProps} keys={['code', 'discountPercent']} wide={['code', 'discountPercent']} />
      </EditorSection>
      <EditorSection index="02" title={t(L('Validity and redemption', 'Hiệu lực và lượt sử dụng'))}>
        <EditorFields {...fieldProps} keys={['startsAt', 'endsAt', 'usageLimit']} wide={['usageLimit']} />
        {record && <Usage used={num(record.usageCount)} limit={num(values.usageLimit)} />}
        <div className="commercial-toggle"><EditorFields {...fieldProps} keys={['isActive']} wide={['isActive']} /></div>
      </EditorSection>
    </div>
    <aside className="commercial-editor-side"><EditorSection index="03" title={t(L('Live preview', 'Xem trước'))}>
      <div className="commercial-voucher-preview"><TicketStub discount={values.discountPercent} /><div className="commercial-preview-body"><strong className="commercial-code">{str(record?.code) || str(values.code) || t(L('Auto-generated code', 'Mã tự sinh'))}</strong>{complete ? <OfferBadge row={draft} now={Date.now()} /> : <Badge tone="neutral">{t(L('Complete the required fields', 'Hoàn thiện thông tin bắt buộc'))}</Badge>}<span>{stamp(draft.startsAt)} – {stamp(draft.endsAt)}</span><Usage used={num(record?.usageCount)} limit={num(values.usageLimit)} /></div></div>
    </EditorSection></aside>
  </fieldset>;
}

export function ServiceAtelierEditor({ record, fields, values, renderField, busy }: EditorProps) {
  const { t, language } = useLocale();
  const fieldProps = { fields, renderField, values };
  const name = (language === 'vi' ? str(values.nameVi) : str(values.name)) || str(values.name) || t(L('Service name', 'Tên dịch vụ'));
  const subtitle = str(values[language === 'vi' ? 'eyebrowVi' : 'eyebrowEn']) || str(values.eyebrowEn);
  const description = str(values[language === 'vi' ? 'descriptionVi' : 'descriptionEn']) || str(values.descriptionEn);
  const unit = (language === 'vi' ? str(values.unitVi) : str(values.unit)) || str(values.unit);
  const cover = str(values.imageUrl);
  return <fieldset disabled={busy} className="commercial-editor service-editor">
    <div className="commercial-editor-main">
      <EditorSection index="01" title={t(L('Service information and price', 'Thông tin & giá dịch vụ'))}>
        {record && <div className="commercial-readonly-code"><Icon name="lock" size={16} /><span>{str(record.code)}</span></div>}
        <EditorFields {...fieldProps} keys={['name', 'nameVi', 'unit', 'unitVi', 'priceVnd']} wide={['priceVnd']} />
      </EditorSection>
      <EditorSection index="02" title={t(L('Bilingual content', 'Nội dung song ngữ'))}>
        <EditorFields {...fieldProps} keys={['eyebrowEn', 'eyebrowVi', 'descriptionEn', 'descriptionVi']} />
      </EditorSection>
    </div>
    <aside className="commercial-editor-side">
      <EditorSection index="03" title={t(L('Cover image', 'Ảnh đại diện'))}><EditorFields {...fieldProps} keys={['imageUrl']} wide={['imageUrl']} /></EditorSection>
      <EditorSection index="04" title={t(L('Live preview', 'Xem trước'))}>
        <div className="commercial-service-preview"><ServicePhoto key={cover} src={cover} name={name} eager /><div className="commercial-preview-body"><span className="commercial-eyebrow">{subtitle}</span><h3>{name}</h3>{description && <p>{description}</p>}<strong>{str(values.priceVnd).trim() && Number.isFinite(Number(values.priceVnd)) ? <Cash value={values.priceVnd} /> : '—'}</strong><span>{unit}</span><ServiceBadge active={Boolean(values.isActive)} /></div></div>
        <div className="commercial-toggle"><EditorFields {...fieldProps} keys={['isActive']} wide={['isActive']} /></div>
      </EditorSection>
    </aside>
  </fieldset>;
}

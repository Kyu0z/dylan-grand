import { useEffect, useState, type ReactNode } from 'react';
import { Button, Card, Empty, Icon, NativeSelect, SearchBox } from '../components/ui';
import { LedgerPagination } from '../components/ledger-pagination';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { pageMeta } from '../lib/pagination';
import { obj, rows, statusText, str, useData, type Field, type Row, type Values } from './business-ui';
import './floor-key-rack.css';

type Filters = { search: string; floor: string; type: string; cleaning: string; sale: string };
const emptyFilters: Filters = { search: '', floor: '', type: '', cleaning: '', sale: '' };
const cleaningStates = ['INSPECTED', 'CLEAN', 'DIRTY'];
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function filterPhysicalRooms(rooms: Row[], filters: Filters) {
  const query = filters.search.trim().toLocaleLowerCase();
  return rooms.filter(room => {
    const type = obj(room.roomType);
    return (!query || [room.number, type.code, type.nameEn, type.nameVi].some(value => str(value).toLocaleLowerCase().includes(query)))
      && (!filters.floor || str(room.floor) === filters.floor)
      && (!filters.type || str(type.code) === filters.type)
      && (!filters.cleaning || str(room.cleaningStatus) === filters.cleaning)
      && (!filters.sale || (room.sellable === true ? 'yes' : 'no') === filters.sale);
  }).sort((a, b) => Number(a.floor) - Number(b.floor) || collator.compare(str(a.number), str(b.number)));
}

export function groupPhysicalRooms(rooms: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const room of rooms) {
    const floor = str(room.floor);
    const group = groups.get(floor) ?? [];
    group.push(room);
    groups.set(floor, group);
  }
  return [...groups].map(([floor, rooms]) => ({ floor, rooms }));
}

export function physicalRoomMetrics(rooms: Row[]) {
  return {
    total: rooms.length,
    sellable: rooms.filter(room => room.sellable === true).length,
    stopped: rooms.filter(room => room.sellable === false).length,
    dirty: rooms.filter(room => room.cleaningStatus === 'DIRTY').length,
  };
}

function typeName(type: Row, vi: boolean) {
  return str(type[vi ? 'nameVi' : 'nameEn']) || str(type.nameEn) || str(type.code);
}

function UnlockIcon({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0M12 14v3" /></svg>;
}

function CleaningStatus({ value }: { value: unknown }) {
  const { t } = useLocale();
  const status = str(value);
  const tone = status === 'INSPECTED' ? 'success' : status === 'CLEAN' ? 'info' : status === 'DIRTY' ? 'warning' : 'neutral';
  const icon = status === 'INSPECTED' ? 'shield' : status === 'CLEAN' ? 'sparkles' : 'info';
  return <span className={`keyrack-status keyrack-${tone}`}><Icon name={icon} size={15} />{t(statusText[status] ?? status) || '—'}</span>;
}

function SaleStatus({ sellable }: { sellable: boolean }) {
  const { t } = useLocale();
  return <span className={`keyrack-status keyrack-${sellable ? 'success' : 'danger'}`}>{sellable ? <UnlockIcon /> : <Icon name="lock" size={15} />}{t(sellable ? L('Selling enabled', 'Đang mở bán') : L('Not sellable', 'Ngừng bán'))}</span>;
}

export function FloorKeyRack({ data, onToggle }: { data: ReturnType<typeof useData<Row[]>>; onToggle: (room: Row) => void }) {
  const { t, language } = useLocale();
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const all = rows(data.data);
  const filtered = filterPhysicalRooms(all, filters);
  const meta = pageMeta(filtered.length, page, pageSize);
  const groups = groupPhysicalRooms(filtered.slice((meta.page - 1) * pageSize, meta.page * pageSize));
  const metrics = physicalRoomMetrics(all);
  const floors = [...new Set(all.map(room => str(room.floor)))].sort((a, b) => Number(a) - Number(b));
  const types = [...new Map(all.map(room => {
    const type = obj(room.roomType);
    return [str(type.code), type] as const;
  })).values()].filter(type => str(type.code)).sort((a, b) => collator.compare(typeName(a, language === 'vi'), typeName(b, language === 'vi')));
  const change = (key: keyof Filters, value: string) => { setFilters(previous => ({ ...previous, [key]: value })); setPage(1); };
  const reset = () => { setFilters(emptyFilters); setPage(1); };
  // Clamp the stored page too, so a later refresh cannot jump back to an obsolete page.
  const currentPage = meta.page;
  useEffect(() => { if (!data.loading && !data.failed) setPage(previous => Math.min(previous, currentPage)); }, [currentPage, data.loading, data.failed]);
  const filterSelect = (key: 'floor' | 'type' | 'cleaning' | 'sale', label: string, choices: { value: string; label: string }[]) => {
    const current = filters[key];
    const available = current && !choices.some(choice => choice.value === current) ? [...choices, { value: current, label: current }] : choices;
    return <NativeSelect label={label} value={current} choices={[{ value: '', label: t(L('All', 'Tất cả')) }, ...available]} onChange={event => change(key, event.target.value)} />;
  };
  const metricItems = [
    { label: t(L('Total rooms', 'Tổng phòng')), value: metrics.total, icon: <Icon name="bed" size={22} />, tone: '' },
    { label: t(L('Selling enabled', 'Đang mở bán')), value: metrics.sellable, icon: <UnlockIcon size={22} />, tone: 'keyrack-success' },
    { label: t(L('Not sellable', 'Ngừng bán')), value: metrics.stopped, icon: <Icon name="lock" size={22} />, tone: 'keyrack-danger' },
    { label: t(L('Dirty rooms', 'Cần dọn')), value: metrics.dirty, icon: <Icon name="info" size={22} />, tone: 'keyrack-warning' },
  ];
  return <section className="floor-key-rack" aria-busy={data.loading || data.refreshing}>
    <div className="keyrack-metrics" aria-label={t(L('All physical rooms', 'Toàn bộ phòng vật lý'))}>
      {metricItems.map(item => <div className="keyrack-metric" key={item.label}>
        <span className={`keyrack-metric-icon ${item.tone}`}>{item.icon}</span>
        <div><span>{item.label}</span><strong>{data.loading || data.failed ? '—' : item.value}</strong></div>
      </div>)}
    </div>
    <Card className="keyrack-toolbar">
      <div className="keyrack-filters">
        <div className="keyrack-search"><span className="form-label">{t(L('Search', 'Tìm kiếm'))}</span><SearchBox value={filters.search} onChange={value => change('search', value)} placeholder={t(L('Room number or type…', 'Số phòng hoặc hạng phòng…'))} /></div>
        {filterSelect('floor', t(L('Floor', 'Tầng')), floors.map(value => ({ value, label: `${t(L('Floor', 'Tầng'))} ${value}` })))}
        {filterSelect('type', t(L('Room type', 'Hạng phòng')), types.map(type => ({ value: str(type.code), label: typeName(type, language === 'vi') })))}
        {filterSelect('cleaning', t(L('Housekeeping', 'Buồng phòng')), cleaningStates.map(value => ({ value, label: t(statusText[value] ?? value) })))}
        {filterSelect('sale', t(L('Selling status', 'Mở bán')), [{ value: 'yes', label: t(L('Selling enabled', 'Đang mở bán')) }, { value: 'no', label: t(L('Not sellable', 'Ngừng bán')) }])}
        <Button type="button" variant="ghost" icon="close" onClick={reset} disabled={!Object.values(filters).some(Boolean)}>{t(L('Clear filters', 'Bỏ lọc'))}</Button>
      </div>
    </Card>
    {data.loading ? <LoadingRegion><div className="keyrack-floor keyrack-loading"><div className="keyrack-floor-label"><Skeleton width="55%" /><Skeleton className="skeleton-title" /><Skeleton /></div><div className="keyrack-grid">{Array.from({ length: 4 }, (_, index) => <div className="keyrack-room skeleton-stack" key={index}><Skeleton className="skeleton-title" width="48%" /><Skeleton /><Skeleton width="80%" /><Skeleton className="skeleton-field" /></div>)}</div></div></LoadingRegion> : data.failed ? <Card><p role="alert">{t(L('Unable to load data.', 'Không thể tải dữ liệu.'))}</p><Button type="button" variant="secondary" onClick={data.reload}>{t(L('Retry', 'Thử lại'))}</Button></Card> : <>
      {data.refreshFailed && <div className="keyrack-refresh-warning" role="status"><Icon name="info" />{t(L('Refresh failed. Showing the last loaded data.', 'Tải lại thất bại. Đang hiển thị dữ liệu đã tải trước đó.'))}<Button type="button" variant="secondary" onClick={data.reload}>{t(L('Retry', 'Thử lại'))}</Button></div>}
      {groups.length ? groups.map(group => <section className="keyrack-floor" key={group.floor} aria-label={`${t(L('Floor', 'Tầng'))} ${group.floor}`}>
        <div className="keyrack-floor-label">
          <span>{t(L('Floor', 'Tầng'))}</span>
          <h2>{group.floor ? group.floor.padStart(2, '0') : '—'}</h2>
          <small>{group.rooms.length} / {all.filter(room => str(room.floor) === group.floor).length} {t(L('rooms shown', 'phòng hiển thị'))}</small>
        </div>
        <div className="keyrack-grid">
          {group.rooms.map(room => {
            const number = str(room.number);
            const sellable = room.sellable === true;
            const action = t(sellable ? L('Stop selling', 'Ngừng bán') : L('Enable selling', 'Mở bán'));
            return <article className={`keyrack-room${sellable ? '' : ' is-closed'}`} key={number}>
              <div className="keyrack-room-head"><h3>{number}</h3><Icon name="key" size={23} /></div>
              <p className="keyrack-type">{typeName(obj(room.roomType), language === 'vi') || '—'}</p>
              <div className="keyrack-statuses"><CleaningStatus value={room.cleaningStatus} /><SaleStatus sellable={sellable} /></div>
              <Button type="button" variant="secondary" className={`keyrack-action ${sellable ? 'keyrack-stop' : 'keyrack-enable'}`} icon={sellable ? 'lock' : undefined} aria-label={`${action} ${number}`} disabled={data.refreshing || data.refreshFailed} onClick={() => onToggle(room)}>{!sellable && <UnlockIcon size={15} />}{action}</Button>
            </article>;
          })}
        </div>
      </section>) : <Card><Empty message={t(L('No matching physical rooms.', 'Không tìm thấy phòng phù hợp.'))} /></Card>}
      <Card className="keyrack-pagination"><LedgerPagination {...meta} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(1); }} /></Card>
      <p className="keyrack-note"><Icon name="info" size={15} />{t(L('Selling status is independent of housekeeping and reservation availability.', 'Trạng thái mở bán độc lập với tình trạng buồng phòng và tồn phòng theo ngày.'))}</p>
    </>}
  </section>;
}

type RegistrationProps = { fields: Field[]; values: Values; renderField: (field: Field) => ReactNode; busy: boolean };

export function RoomRegistrationEditor({ fields, values, renderField, busy }: RegistrationProps) {
  const { t, language } = useLocale();
  // Only the preview needs the catalogue. The form keeps its existing RemoteSelect.
  const catalogue = useData<Row[]>('/admin/room-types', { live: false });
  const code = str(values.roomTypeCode);
  const type = rows(catalogue.data).find(room => str(room.code) === code);
  const name = type ? typeName(type, language === 'vi') : code;
  const number = str(values.number).trim();
  const floor = str(values.floor).trim();
  const render = (key: string) => fields.filter(field => field.key === key).map(field => <div key={field.key} className={key === 'roomTypeCode' ? 'keyrack-field-wide' : ''}>{renderField(field)}</div>);
  return <fieldset disabled={busy} className="keyrack-registration">
    <aside className="keyrack-registration-preview">
      <div className="keyrack-preview-label">{t(L('Room preview', 'Xem trước phòng'))}</div>
      <Icon name="key" size={30} />
      <strong className="keyrack-preview-number">{number || '—'}</strong>
      <span className="keyrack-preview-floor">{t(L('Floor', 'Tầng'))} {floor ? floor.padStart(2, '0') : '—'}</span>
      <div className="keyrack-preview-type">{name || t(L('Select a room type', 'Chọn hạng phòng'))}</div>
    </aside>
    <div className="keyrack-registration-fields">
      <div className="keyrack-registration-grid">{render('number')}{render('floor')}{render('roomTypeCode')}</div>
      <p className="keyrack-note"><Icon name="info" size={16} />{t(L('The physical room will be linked to the selected room type.', 'Phòng vật lý sẽ được liên kết với hạng phòng đã chọn.'))}</p>
    </div>
  </fieldset>;
}

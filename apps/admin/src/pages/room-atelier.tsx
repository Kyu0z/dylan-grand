import { useState, type ReactNode } from 'react';
import { Badge, Button, Card, Empty, Icon, SearchBox } from '../components/ui';
import { LedgerPagination } from '../components/ledger-pagination';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { pageMeta } from '../lib/pagination';
import { Cash, num, obj, rows, str, type Field, type Row, type Values, type useData } from './business-ui';
import './room-atelier.css';

type PublicationFilter = 'all' | 'published' | 'draft';

export function filterRoomCollection(rooms: Row[], search: string, status: PublicationFilter) {
  const query = search.trim().toLocaleLowerCase();
  return rooms.filter(room => {
    const matchesStatus = status === 'all' || Boolean(room.isPublished) === (status === 'published');
    const matchesSearch = !query || [room.code, room.nameEn, room.nameVi]
      .some(value => str(value).toLocaleLowerCase().includes(query));
    return matchesStatus && matchesSearch;
  });
}

function RoomPhoto({ src, name, eager = false }: { src: string; name: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  const { t } = useLocale();
  return <div className="atelier-photo">
    {src && !failed ? <img src={src} alt={name} loading={eager ? 'eager' : 'lazy'} onError={() => setFailed(true)} /> :
      <div className="atelier-photo-placeholder">
        <Icon name="image" size={30} />
        <span>{t(L('No room photo', 'Chưa có ảnh phòng'))}</span>
      </div>}
  </div>;
}

function Publication({ published }: { published: boolean }) {
  const { t } = useLocale();
  return <Badge tone={published ? 'success' : 'neutral'}>
    {t(published ? L('Published', 'Công khai') : L('Draft', 'Bản nháp'))}
  </Badge>;
}

function RoomSpecs({ guests, area, count }: { guests: unknown; area: unknown; count?: unknown }) {
  const { t } = useLocale();
  return <dl className="atelier-specs">
    <div>
      <dt><Icon name="users" size={15} />{t(L('Guests', 'Số khách'))}</dt>
      <dd>{str(guests) || '—'}</dd>
    </div>
    <div>
      <dt><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5" /></svg>{t(L('Size', 'Diện tích'))}</dt>
      <dd>{str(area) ? `${str(area)} m²` : '—'}</dd>
    </div>
    {count !== undefined && <div>
      <dt><Icon name="bed" size={15} />{t(L('Physical rooms', 'Phòng vật lý'))}</dt>
      <dd>{num(count)}</dd>
    </div>}
  </dl>;
}

function RoomRate({ value }: { value: unknown }) {
  const { t } = useLocale();
  return <div className="atelier-rate">
    <span>{t(L('Base rate / night', 'Giá cơ bản / đêm'))}</span>
    <strong>{str(value).trim() && Number.isFinite(Number(value)) ? <Cash value={value} /> : '—'}</strong>
  </div>;
}

export function RoomCollection({ data, onEdit }: { data: ReturnType<typeof useData<Row[]>>; onEdit: (room: Row) => void }) {
  const { t, language } = useLocale();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<PublicationFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const all = rows(data.data);
  const filtered = filterRoomCollection(all, search, status);
  const meta = pageMeta(filtered.length, page, pageSize);
  const visible = filtered.slice((meta.page - 1) * pageSize, meta.page * pageSize);
  const published = all.filter(room => room.isPublished).length;
  const filters: { value: PublicationFilter; label: string; count: number }[] = [
    { value: 'all', label: t(L('All', 'Tất cả')), count: all.length },
    { value: 'published', label: t(L('Published', 'Công khai')), count: published },
    { value: 'draft', label: t(L('Draft', 'Bản nháp')), count: all.length - published },
  ];
  return <section className="atelier-collection" aria-busy={data.refreshing}>
    <Card className="atelier-toolbar">
      <div className="atelier-toolbar-row">
        <div className="atelier-filters" role="group" aria-label={t(L('Publication status', 'Trạng thái công khai'))}>
          {filters.map(item => <button key={item.value} type="button" aria-pressed={status === item.value} className={status === item.value ? 'is-active' : ''} onClick={() => { setStatus(item.value); setPage(1); }}>
            {item.label}<span>{data.loading ? '—' : item.count}</span>
          </button>)}
        </div>
        <SearchBox value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder={t(L('Search room types…', 'Tìm hạng phòng…'))} />
      </div>
    </Card>
    {data.loading ? <LoadingRegion className="atelier-grid">
      {Array.from({ length: 4 }, (_, index) => <div className="atelier-card" key={index}>
        <Skeleton className="atelier-photo" />
        <div className="atelier-card-body skeleton-stack"><Skeleton width="45%" /><Skeleton width="70%" /><Skeleton /><Skeleton width="50%" /></div>
      </div>)}
    </LoadingRegion> : data.failed ? <Card>
      <p role="alert">{t(L('Unable to load data.', 'Không thể tải dữ liệu.'))}</p>
      <Button type="button" variant="secondary" onClick={data.reload}>{t(L('Retry', 'Thử lại'))}</Button>
    </Card> : <>
      {data.refreshFailed && <div className="atelier-refresh-warning" role="status">
        <Icon name="info" size={16} />{t(L('Refresh failed. Showing the last loaded data.', 'Tải lại thất bại. Đang hiển thị dữ liệu đã tải trước đó.'))}
        <Button type="button" variant="secondary" onClick={data.reload}>{t(L('Retry', 'Thử lại'))}</Button>
      </div>}
      {visible.length ? <div className="atelier-grid">
        {visible.map(room => {
          const name = str(room[language === 'vi' ? 'nameVi' : 'nameEn']) || str(room.nameEn) || str(room.code);
          const alternateName = str(room[language === 'vi' ? 'nameEn' : 'nameVi']);
          const images = Array.isArray(room.imageUrls) ? room.imageUrls : [];
          const cover = str(images[0]);
          return <article className="atelier-card" key={str(room.code)}>
            <div className="atelier-cover">
              <RoomPhoto key={cover} src={cover} name={name} />
              <span className="atelier-cover-count"><Icon name="image" size={15} />{images.length}</span>
            </div>
            <div className="atelier-card-body">
              <div className="atelier-card-top"><span className="atelier-code">{str(room.code)}</span><Publication published={Boolean(room.isPublished)} /></div>
              <div className="atelier-names"><h2>{name}</h2>{alternateName && alternateName !== name && <p>{alternateName}</p>}</div>
              <RoomSpecs guests={room.maxGuests} area={room.sizeSqm} count={num(obj(room._count).physicalRooms)} />
              <div className="atelier-card-footer">
                <RoomRate value={room.baseRateVnd} />
                <Button type="button" icon="edit" variant="secondary" aria-label={`${t(L('Edit', 'Chỉnh sửa'))} ${name}`} onClick={() => onEdit(room)}>{t(L('Edit', 'Chỉnh sửa'))}</Button>
              </div>
            </div>
          </article>;
        })}
      </div> : <Card><Empty message={t(L('No matching room types.', 'Không có hạng phòng phù hợp.'))} /></Card>}
      <Card className="atelier-pagination"><LedgerPagination {...meta} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(1); }} /></Card>
    </>}
  </section>;
}

type EditorProps = {
  room: Row;
  fields: Field[];
  values: Values;
  renderField: (field: Field) => ReactNode;
  busy: boolean;
};

export function RoomAtelierEditor({ room, fields, values, renderField, busy }: EditorProps) {
  const { t, language } = useLocale();
  const basicKeys = ['nameEn', 'nameVi', 'maxGuests', 'sizeSqm', 'baseRateVnd'];
  const contentKeys = ['bedsEn', 'bedsVi', 'viewEn', 'viewVi', 'descriptionEn', 'descriptionVi', 'amenities'];
  const fieldGroup = (keys: string[]) => keys.flatMap(key => fields.filter(field => field.key === key)).map(field =>
    <div key={field.key} className={field.key === 'baseRateVnd' || field.key === 'amenities' ? 'atelier-field-wide' : ''}>{renderField(field)}</div>);
  const name = str(values[language === 'vi' ? 'nameVi' : 'nameEn']).trim() || str(values.nameEn).trim() || t(L('Room type name', 'Tên hạng phòng'));
  const alternateName = str(values[language === 'vi' ? 'nameEn' : 'nameVi']).trim();
  const cover = str(values.imageUrls).split('\n').map(url => url.trim()).filter(Boolean)[0] || '';
  const rate = room.code ? room.baseRateVnd : values.baseRateVnd;
  return <fieldset disabled={busy} className="room-atelier-editor">
    <div className="atelier-editor-main">
      <section className="atelier-editor-section">
        <h3><span>01</span>{t(L('Basic information', 'Thông tin cơ bản'))}</h3>
        <div className="atelier-field-grid">{fieldGroup(basicKeys)}</div>
        {Boolean(room.code) && <div className="atelier-readonly-rate">
          <RoomRate value={rate} />
          <p><Icon name="lock" size={14} />{t(L('Manage existing base rates in Pricing.', 'Chỉnh sửa giá cơ bản hiện có tại Giá phòng.'))}</p>
        </div>}
      </section>
      <section className="atelier-editor-section">
        <h3><span>02</span>{t(L('Bilingual content', 'Nội dung song ngữ'))}</h3>
        <div className="atelier-field-grid">{fieldGroup(contentKeys)}</div>
      </section>
    </div>
    <aside className="atelier-editor-side">
      <section className="atelier-editor-section">
        <h3><span>03</span>{t(L('Photo gallery', 'Thư viện ảnh'))}</h3>
        {fieldGroup(['imageUrls'])}
      </section>
      <section className="atelier-editor-section atelier-preview">
        <h3><span>04</span>{t(L('Live preview', 'Xem trước'))}</h3>
        <div className="atelier-preview-card">
          <RoomPhoto key={cover} src={cover} name={name} eager />
          <div className="atelier-card-body">
            <Publication published={Boolean(values.isPublished)} />
            <div className="atelier-names"><h2>{name}</h2>{alternateName && alternateName !== name && <p>{alternateName}</p>}</div>
            <RoomSpecs guests={values.maxGuests} area={values.sizeSqm} />
            <RoomRate value={rate} />
          </div>
        </div>
        <div className="room-atelier-publication">
          {fieldGroup(['isPublished'])}
          <p>{t(L('Published room types are visible on the guest website.', 'Hạng phòng công khai được hiển thị trên website khách hàng.'))}</p>
        </div>
      </section>
    </aside>
  </fieldset>;
}

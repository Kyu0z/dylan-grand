import { Badge, Button, Card, Empty, Icon } from '../components/ui';
import { LedgerPagination } from '../components/ledger-pagination';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { hotelNow } from '../lib/date-picker';
import { displayDate, str, type Row, type useData, type usePagedData } from './business-ui';
import './property-passport.css';

type PropertyData = ReturnType<typeof useData<Row>>;
type InquiryData = ReturnType<typeof usePagedData>;

const initials = (name: unknown) => str(name).trim().split(/\s+/).filter(Boolean)
  .slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '—';

function receivedDate(value: unknown) {
  const instant = new Date(str(value));
  return Number.isFinite(instant.valueOf()) ? displayDate(hotelNow(instant)) : '—';
}

function Retry({ reload }: { reload: () => void }) {
  const { t } = useLocale();
  return <div className="passport-error" role="alert">
    <p>{t(L('Unable to load data.', 'Không thể tải dữ liệu.'))}</p>
    <Button type="button" variant="secondary" icon="refresh" onClick={reload}>{t(L('Retry', 'Thử lại'))}</Button>
  </div>;
}

export function PropertyPassport({ data, onEdit }: { data: PropertyData; onEdit: () => void }) {
  const { t } = useLocale();
  const tr = (en: string, vi: string) => t(L(en, vi));
  const property = data.data;
  const unavailable = tr('Not provided', 'Chưa có nội dung');
  const contactFields = [
    { key: 'email', label: tr('Contact email', 'Email liên hệ'), icon: 'mail' },
    { key: 'phone', label: tr('Phone', 'Điện thoại'), icon: 'phone' },
    { key: 'address', label: tr('Address', 'Địa chỉ'), icon: 'pin' },
  ];
  const hours = [
    { key: 'checkInTime', label: tr('Check-in', 'Nhận phòng') },
    { key: 'checkOutTime', label: tr('Check-out', 'Trả phòng') },
  ];
  return <Card
    className="passport-panel"
    title={tr('Property information', 'Thông tin khách sạn')}
    subtitle={tr('Identity & contact information', 'Nhận diện & thông tin liên hệ')}
    action={<Button type="button" variant="secondary" icon="edit" disabled={!property || data.loading || data.failed} onClick={onEdit}>{tr('Edit', 'Chỉnh sửa')}</Button>}
  >
    {data.loading ? <LoadingRegion className="passport-identity passport-loading">
      <Skeleton className="passport-skeleton-brand" />
      <div className="skeleton-stack"><Skeleton width="55%" /><Skeleton width="35%" /><Skeleton className="passport-skeleton-hours" /><Skeleton /><Skeleton /></div>
    </LoadingRegion> : data.failed || !property ? <Retry reload={data.reload} /> : <div className="passport-identity" aria-busy={data.refreshing}>
      <div className="passport-brand">
        <span className="passport-eyebrow">{tr('Property identity', 'Nhận diện khách sạn')}</span>
        <img src="/brand/dylan-art-deco-stacked.svg" alt="Dylan Grand Hotel" />
        <span className="passport-brand-caption">{str(property.address) || str(property.nameEn) || 'Dylan Grand Hotel'}</span>
      </div>
      <div className="passport-body">
        <div className="passport-topline">
          <div className="passport-names">
            <span className="passport-eyebrow">{tr('Hotel name (EN)', 'Tên khách sạn (EN)')}</span>
            <h3>{str(property.nameEn) || '—'}</h3>
            <span className="passport-field-label">{tr('Hotel name (VI)', 'Tên khách sạn (VI)')}</span>
            <p>{str(property.nameVi) || '—'}</p>
          </div>
          <div className="passport-hours">
            {hours.map(hour => <div className="passport-hour" key={hour.key}>
              <span><Icon name="clock" size={15} />{hour.label}</span>
              <strong>{str(property[hour.key]) || '—'}</strong>
            </div>)}
          </div>
        </div>
        <dl className="passport-contacts">
          {contactFields.map(field => <div className={`passport-contact passport-contact-${field.key}`} key={field.key}>
            {field.icon === 'phone' ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 18 18 0 0 1-7.8-2.8 18 18 0 0 1-5.5-5.5 18 18 0 0 1-2.8-7.8A2 2 0 0 1 5.7 3h3a2 2 0 0 1 2 1.7l.5 3a2 2 0 0 1-.6 2.1l-1.3 1.3a14 14 0 0 0 5.5 5.5l1.3-1.3a2 2 0 0 1 2.1-.6l3 .5a2 2 0 0 1 .8 1.7Z" /></svg> : field.icon === 'pin' ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg> : <Icon name={field.icon} size={17} />}
            <div><dt>{field.label}</dt><dd>{str(property[field.key]) || '—'}</dd></div>
          </div>)}
        </dl>
        <div className="passport-descriptions">
          {(['En', 'Vi'] as const).map(language => {
            const description = str(property[`description${language}`]);
            return <div key={language}>
              <span className="passport-field-label">{tr(`Description (${language.toUpperCase()})`, `Mô tả (${language.toUpperCase()})`)}</span>
              <p className={description ? '' : 'passport-muted'}>{description || unavailable}</p>
            </div>;
          })}
        </div>
      </div>
    </div>}
  </Card>;
}

export function ConciergeLetters({ data, status, search, onStatusChange, onSearchChange, onResolve }: {
  data: InquiryData;
  status: string;
  search: string;
  onStatusChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  onResolve: (row: Row) => void;
}) {
  const { t, language } = useLocale();
  const tr = (en: string, vi: string) => t(L(en, vi));
  const counts = data.data?.counts;
  const format = (value: number) => value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-GB');
  const filters = [
    { id: 'all', label: tr('All', 'Tất cả') },
    { id: 'pending', label: tr('Awaiting handling', 'Chờ xử lý') },
    { id: 'done', label: tr('Handled', 'Đã xử lý') },
  ];
  return <Card
    className="passport-inbox"
    title={tr('Guest enquiries', 'Liên hệ của khách')}
    subtitle={tr('Receive and manage requests from the hotel website', 'Tiếp nhận và theo dõi các yêu cầu gửi từ website')}
    action={counts && typeof counts.pending === 'number' && typeof counts.done === 'number' ? <div className="passport-counts" aria-live="polite">
      <Badge tone="warning">{format(counts.pending)} {tr('awaiting handling', 'chờ xử lý')}</Badge>
      <Badge tone="success">{format(counts.done)} {tr('handled', 'đã xử lý')}</Badge>
    </div> : undefined}
  >
    <div className="passport-inbox-tools">
      <div className="passport-filters" role="group" aria-label={tr('Enquiry status', 'Trạng thái liên hệ')}>
        {filters.map(filter => <button key={filter.id} type="button" aria-pressed={status === filter.id} className={status === filter.id ? 'active' : ''} onClick={() => onStatusChange(filter.id)}>{filter.label}</button>)}
      </div>
      <label className="search-box passport-search">
        <Icon name="search" size={17} />
        <input type="search" aria-label={tr('Search enquiries', 'Tìm liên hệ')} placeholder={tr('Search name, email, subject or message…', 'Tìm tên, email, chủ đề hoặc nội dung…')} value={search} maxLength={200} onChange={event => onSearchChange(event.target.value)} />
      </label>
    </div>
    {data.loading ? <LoadingRegion className="passport-letters passport-letters-loading">
      {Array.from({ length: Math.min(data.pageSize, 5) }, (_, index) => <div className="passport-letter" key={index}><div className="skeleton-stack"><Skeleton width="65%" /><Skeleton /></div><div className="skeleton-stack"><Skeleton width="35%" /><Skeleton /><Skeleton width="80%" /></div></div>)}
    </LoadingRegion> : data.failed ? <Retry reload={data.reload} /> : <div aria-busy={data.refreshing}>
      {data.items.length ? <div className="passport-letters">
        {data.items.map(row => {
          const handled = row.resolved === true;
          return <article key={str(row.id)} className={`passport-letter${handled ? '' : ' passport-letter-pending'}`}>
            <div className="passport-sender">
              <div className="passport-sender-heading">
                <span className="passport-initial" aria-hidden="true">{initials(row.name)}</span>
                <div><h3>{str(row.name) || '—'}</h3><p>{str(row.email) || '—'}</p></div>
              </div>
              <span className="passport-date"><Icon name="clock" size={15} />{receivedDate(row.createdAt)}</span>
              <Badge tone={handled ? 'success' : 'warning'}>{handled ? tr('Handled', 'Đã xử lý') : tr('Awaiting handling', 'Chờ xử lý')}</Badge>
            </div>
            <div className="passport-letter-body">
              <div className="passport-topic"><Icon name="tag" size={16} /><h3>{str(row.topic) || '—'}</h3></div>
              <p className="passport-message">{str(row.message) || '—'}</p>
              <div className="passport-letter-footer">
                <span className="passport-muted">{handled ? tr('Enquiry handled', 'Đã hoàn thành xử lý') : tr('Guest enquiry', 'Liên hệ của khách')}</span>
                {handled ? <span className="passport-handled"><Icon name="check" size={16} />{tr('Handled', 'Đã xử lý')}{row.resolvedAt ? ` · ${receivedDate(row.resolvedAt)}` : ''}</span> : <Button type="button" icon="check" onClick={() => onResolve(row)}>{tr('Mark handled', 'Đánh dấu đã xử lý')}</Button>}
              </div>
            </div>
          </article>;
        })}
      </div> : <Empty message={tr('No matching enquiries.', 'Không có liên hệ phù hợp.')} />}
      <LedgerPagination {...data.pagination} />
    </div>}
  </Card>;
}

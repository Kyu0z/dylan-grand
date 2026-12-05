import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, Empty, Icon, Modal, NativeSelect, PageHeader, SearchBox, TablePaginationScope, TextArea } from '../components/ui';
import { GuestContact } from '../components/guest-contact';
import { LedgerPagination } from '../components/ledger-pagination';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { useAdminAuth } from '../lib/admin-auth';
import { useLocale } from '../lib/locale';
import { L } from '../lib/domain';
import { hotelNow } from '../lib/date-picker';
import { Cash, DataState, StatusValue, Table, col, displayDate, num, obj, pathId, rows, str, useData, useDebouncedText, usePagedData, type Row } from './business-ui';
import './guest-workspace.css';
const initials = (value: unknown) => str(value).trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '—';
const instantDate = (value: unknown) => {
    const instant = new Date(str(value));
    return Number.isFinite(instant.valueOf()) ? displayDate(hotelNow(instant)) : '—';
};
const completed = (bookings: Row[]) => bookings.filter(booking => booking.status === 'CHECKED_OUT');
const bookedNights = (booking: Row) => Math.max(0, (Date.parse(str(booking.checkOut).slice(0, 10)) - Date.parse(str(booking.checkIn).slice(0, 10))) / 86400000) || 0;
const reviewExists = (booking: Row) => Boolean(obj(booking.review).id);
type ProfileTab = 'overview' | 'history' | 'reviews';
type ReviewAction = {
    row: Row;
    kind: 'publish' | 'hide' | 'respond';
};
function Avatar({ name, large = false }: {
    name: unknown;
    large?: boolean;
}) {
    return <span className={`guest-avatar${large ? ' guest-avatar-large' : ''}`} aria-hidden="true">{initials(name)}</span>;
}
function GuestReviews({ guestId, refreshKey, onChanged }: {
    guestId?: string;
    refreshKey: number;
    onChanged: () => void;
}) {
    const { t, language } = useLocale();
    const { api, user } = useAdminAuth();
    const tr = (en: string, vi: string) => t(L(en, vi));
    const manager = user?.role === 'ADMIN' || user?.role === 'MANAGER';
    const [status, setStatus] = useState('');
    const [stars, setStars] = useState('');
    const [action, setAction] = useState<ReviewAction | null>(null);
    const [response, setResponse] = useState('');
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const data = usePagedData('/admin/guests/reviews', { guestId: guestId ?? '', status, stars });
    const lastRefresh = useRef(refreshKey);
    useEffect(() => {
        if (lastRefresh.current === refreshKey)
            return;
        lastRefresh.current = refreshKey;
        data.reload();
    }, [refreshKey, data.reload]);
    const open = (row: Row, kind: ReviewAction['kind']) => {
        setResponse(str(row.response));
        setAction({ row, kind });
    };
    const save = async () => {
        if (!manager || !action || lock.current || response.length > 2000)
            return;
        lock.current = true;
        setBusy(true);
        try {
            // Only send the field being changed; replying never publishes a hidden review.
            await api(`/admin/guests/reviews/${pathId(action.row.id)}`, {
                method: 'PATCH',
                body: action.kind === 'respond' ? { response: response.trim() } : { isVisible: action.kind === 'publish' },
            });
            setAction(null);
            onChanged();
        }
        catch { /* API toast handles failures. */ }
        finally {
            lock.current = false;
            setBusy(false);
        }
    };
    const statuses = [
        { value: '', label: tr('All reviews', 'Tất cả đánh giá') },
        { value: 'awaiting', label: tr('Awaiting response', 'Chờ phản hồi') },
        { value: 'responded', label: tr('Responded', 'Đã phản hồi') },
        { value: 'visible', label: tr('Visible', 'Đang hiển thị') },
        { value: 'hidden', label: tr('Hidden', 'Đang ẩn') },
    ];
    const ratingCount = data.data?.counts?.ratingCount ?? 0;
    const averageRating = data.data?.counts?.averageRating ?? 0;
    return <div className="guest-review-inbox">
    {data.data?.counts && <div className="guest-review-summary">
        <div>
          <strong>{tr('Guest satisfaction', 'Mức độ hài lòng')}</strong>
          <small>{tr('All verified reviews in this view, including hidden reviews.', 'Tất cả đánh giá xác thực trong phạm vi này, bao gồm đánh giá ẩn.')}</small>
        </div>
        <div>
          <strong>
            <Icon name="star" size={19}/>
            {ratingCount ? `${averageRating.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / 5` : '—'}
          </strong>
          <small>{ratingCount} {tr('verified reviews', 'đánh giá xác thực')}</small>
        </div>
      </div>}
    <div className="guest-review-filters">
      <div className="guest-filter-tabs" aria-label={tr('Review status', 'Trạng thái đánh giá')}>
        {statuses.map(item => <button key={item.value} type="button" aria-pressed={status === item.value} className={status === item.value ? 'active' : ''} onClick={() => setStatus(item.value)}>{item.label}</button>)}
      </div>
      <NativeSelect label={tr('Rating', 'Số sao')} value={stars} onChange={event => setStars(event.target.value)} choices={[{ value: '', label: tr('All ratings', 'Tất cả số sao') }, ...[5, 4, 3, 2, 1].map(n => ({ value: String(n), label: `${n} ${tr(n === 1 ? 'star' : 'stars', 'sao')}` }))]}/>
    
      </div>
    {data.refreshFailed && <p className="field-help" role="alert">{tr('Refresh failed. Please reload before making changes.', 'Không tải được dữ liệu mới. Vui lòng tải lại trước khi thay đổi.')}</p>}
    <DataState {...data}>
      <div className="guest-review-list">
        {data.items.length ? data.items.map(row => {
            const booking = obj(row.booking);
            const guest = obj(booking.guest);
            const type = obj(booking.roomType);
            const name = str(guest.name);
            const reply = str(row.response);
            const visible = Boolean(row.isVisible);
            const rating = Math.min(5, Math.max(0, Math.trunc(num(row.stars)) || 0));
            const disabled = data.refreshing || data.refreshFailed || busy;
            return <article key={str(row.id)} className="guest-review-card">
            <div className="guest-review-heading">
              <Avatar name={name}/>
              <div className="guest-review-identity">
                          <strong>{name || '—'}</strong>
                          <small>{[str(type[language === 'vi' ? 'nameVi' : 'nameEn']), str(booking.code), instantDate(row.createdAt)].filter(Boolean).join(' · ')}</small>
                        </div>
              <div className="guest-review-rating">
                <span className="guest-stars" aria-label={`${rating}/5 ${tr('stars', 'sao')}`}>{Array.from({ length: 5 }, (_, index) => <span key={index} aria-hidden="true" className={index < rating ? 'filled' : ''}>★</span>)}</span>
                <small><Icon name="shield" size={13}/>{tr('Verified stay', 'Lưu trú xác thực')}</small>
              
                        </div>
            
                    </div>
            <p className="guest-review-comment">{str(row.comment) || '—'}</p>
            {reply && <div className="guest-review-reply">
                      <strong><Icon name="message" size={15}/>{tr('Hotel response', 'Phản hồi của khách sạn')}</strong>
                      <p>{reply}</p>
                    </div>}
            <div className="guest-review-footer">
              <div className="guest-review-state">
                          <Badge tone={reply.trim() ? 'success' : 'warning'}>{reply.trim() ? tr('Responded', 'Đã phản hồi') : tr('Awaiting response', 'Chờ phản hồi')}</Badge>
                          <span>
                            <Icon name={visible ? 'eye' : 'eye-off'} size={15}/>
                            {visible ? tr('Visible', 'Đang hiển thị') : tr('Hidden', 'Đang ẩn')}
                          </span>
                        </div>
              {manager && <div className="guest-review-actions">
                <Button type="button" variant="secondary" icon="eye" className="guest-action-visible" disabled={disabled || visible} onClick={() => open(row, 'publish')}>{tr('Visible', 'Hiển thị')}</Button>
                <Button type="button" variant="secondary" icon="eye-off" className="guest-action-hide" disabled={disabled || !visible} onClick={() => open(row, 'hide')}>{tr('Hide', 'Ẩn')}</Button>
                <Button type="button" icon={reply.trim() ? 'edit' : 'message'} className="guest-action-respond" disabled={disabled} onClick={() => open(row, 'respond')}>{reply.trim() ? tr('Edit response', 'Sửa phản hồi') : tr('Respond', 'Phản hồi')}</Button>
              
                        </div>}
            
                    </div>
          
                  </article>;
        }) : <Empty message={tr('No reviews match these filters.', 'Không có đánh giá phù hợp.')}/>}
      </div>
      <LedgerPagination {...data.pagination}/>
    
      </DataState>
    {manager && action && <Modal title={action.kind === 'respond' ? tr('Guest response', 'Phản hồi khách hàng') : action.kind === 'publish' ? tr('Publish review', 'Hiển thị đánh giá') : tr('Hide review', 'Ẩn đánh giá')} onClose={() => { if (!busy)
            setAction(null); }} footer={<>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => setAction(null)}>{tr('Cancel', 'Hủy')}</Button>
                  <Button type="button" icon={action.kind === 'respond' ? 'message' : action.kind === 'publish' ? 'eye' : 'eye-off'} disabled={busy || response.length > 2000} onClick={() => void save()}>{busy ? tr('Saving…', 'Đang lưu…') : tr('Confirm', 'Xác nhận')}</Button>
                </>}>
      <div className="guest-review-dialog">
        <p className="guest-review-comment">{str(action.row.comment)}</p>
        {action.kind === 'respond' ? <>
                <TextArea label={tr('Hotel response', 'Phản hồi của khách sạn')} value={response} maxLength={2000} rows={5} disabled={busy} onChange={event => setResponse(event.target.value)}/>
                <small className="field-help">{response.length}/2000 · {tr('Review visibility will not change.', 'Trạng thái hiển thị sẽ không thay đổi.')}</small>
              </> : <p>{action.kind === 'publish' ? tr('Make this verified review visible on the hotel website?', 'Hiển thị đánh giá xác thực này trên website khách sạn?') : tr('Hide this review from the hotel website? The review and its response will be retained.', 'Ẩn đánh giá khỏi website khách sạn? Nội dung và phản hồi vẫn được lưu giữ.')}</p>}
      
          </div>
    
      </Modal>}
  
    </div>;
}
function GuestProfile({ guest, tab, onTab, refreshKey, onChanged }: {
    guest: Row;
    tab: ProfileTab;
    onTab: (tab: ProfileTab) => void;
    refreshKey: number;
    onChanged: () => void;
}) {
    const { t, language } = useLocale();
    const tr = (en: string, vi: string) => t(L(en, vi));
    const bookings = rows(guest.bookings);
    const stays = completed(bookings);
    const latest = [...stays].sort((a, b) => str(b.checkedOutAt || b.checkOut).localeCompare(str(a.checkedOutAt || a.checkOut)))[0];
    const reviewCount = bookings.filter(reviewExists).length;
    const activity = bookings.flatMap(booking => [
        { label: tr('Reservation created', 'Đã tạo đặt phòng'), at: booking.createdAt, icon: 'calendar', code: booking.code },
        { label: tr('Checked in', 'Đã nhận phòng'), at: booking.checkedInAt, icon: 'door', code: booking.code },
        { label: tr('Stay completed', 'Đã hoàn tất lưu trú'), at: booking.checkedOutAt, icon: 'check', code: booking.code },
        { label: tr('Review submitted', 'Đã gửi đánh giá'), at: obj(booking.review).createdAt, icon: 'star', code: booking.code },
    ]).filter(item => Number.isFinite(Date.parse(str(item.at)))).sort((a, b) => Date.parse(str(b.at)) - Date.parse(str(a.at))).slice(0, 5);
    const tabs: {
        key: ProfileTab;
        label: string;
    }[] = [{ key: 'overview', label: tr('Overview', 'Tổng quan') }, { key: 'history', label: tr('Booking history', 'Lịch sử đặt phòng') }, { key: 'reviews', label: tr('Reviews', 'Đánh giá') }];
    return <>
    <div className="guest-profile-header">
      <Avatar name={guest.name} large/>
      <div className="guest-profile-name">
            <h2>{str(guest.name) || '—'}</h2>
            <span>{tr('Guest since', 'Khách từ')} {instantDate(guest.createdAt)}</span>
          </div>
      <Badge tone={stays.length > 1 ? 'gold' : 'neutral'}>{stays.length > 1 ? tr('Returning guest', 'Khách quay lại') : stays.length === 1 ? tr('One completed stay', 'Đã lưu trú một lần') : tr('No completed stays', 'Chưa hoàn tất lưu trú')}</Badge>
    
      </div>
    <div className="guest-profile-metrics">
      {[{ label: tr('Bookings', 'Đặt phòng'), value: bookings.length, icon: 'calendar' }, { label: tr('Completed stays', 'Lưu trú hoàn tất'), value: stays.length, icon: 'check' }, { label: tr('Booked nights¹', 'Đêm đặt¹'), value: stays.reduce((sum, booking) => sum + bookedNights(booking), 0), icon: 'moon' }, { label: tr('Reviews', 'Đánh giá'), value: reviewCount, icon: 'star' }].map(item => <div key={item.label} className="guest-profile-metric">
            <span><Icon name={item.icon} size={16}/>{item.label}</span>
            <strong>{item.value}</strong>
          </div>)}
    </div>
    <small className="guest-metric-note">{tr('¹ Scheduled nights of completed bookings, not actual nights stayed.', '¹ Số đêm theo đặt phòng đã hoàn tất, không phải số đêm lưu trú thực tế.')}</small>
    <div className="guest-section-tabs" aria-label={tr('Guest profile views', 'Thông tin hồ sơ khách')}>
      {tabs.map(item => <button key={item.key} type="button" aria-pressed={tab === item.key} className={tab === item.key ? 'active' : ''} onClick={() => onTab(item.key)}>{item.label}</button>)}
    </div>
    {tab === 'overview' && <div className="guest-profile-overview">
      <section className="guest-overview-block">
            <h3><Icon name="users" size={17}/>{tr('Contact information', 'Thông tin liên hệ')}</h3>
            <dl>
              <dt>Email</dt>
              <dd>{guest.email ? <GuestContact email={guest.email}/> : '—'}</dd>
              <dt>{tr('Phone', 'Điện thoại')}</dt>
              <dd>{guest.phone ? <GuestContact phone={guest.phone}/> : '—'}</dd>
              <dt>{tr('Last completed stay', 'Lưu trú hoàn tất gần nhất')}</dt>
              <dd>{latest ? latest.checkedOutAt ? instantDate(latest.checkedOutAt) : displayDate(latest.checkOut) : '—'}</dd>
            </dl>
          </section>
      <section className="guest-overview-block">
            <h3><Icon name="clock" size={17}/>{tr('Recent guest activity', 'Hoạt động gần đây')}</h3>
            {activity.length ? <ol className="guest-timeline">{activity.map(item => <li key={`${str(item.code)}:${item.icon}`}>
                <span className="guest-timeline-icon"><Icon name={item.icon} size={14}/></span>
                <div><strong>{item.label}</strong><small>{instantDate(item.at)} · {str(item.code)}</small></div>
              </li>)}</ol> : <Empty message={tr('No activity yet.', 'Chưa có hoạt động.')}/>}
          </section>
    
      </div>}
    {tab === 'history' && <Table resetKey={str(guest.id)} data={bookings} columns={[
                col('code', 'Reservation', 'Đặt phòng'),
                col('room', 'Room', 'Phòng', row => <div className="guest-room-cell">
                    <strong>{str(obj(row.room).number) || '—'}</strong>
                    <small>{str(obj(row.roomType)[language === 'vi' ? 'nameVi' : 'nameEn'])}</small>
                  </div>),
                col('dates', 'Stay dates', 'Ngày lưu trú', row => <>{displayDate(row.checkIn)} – {displayDate(row.checkOut)}</>),
                col('status', 'Status', 'Trạng thái', row => <StatusValue value={row.status}/>),
                col('totalVnd', 'Booking total', 'Tổng đặt phòng', row => <Cash value={row.totalVnd}/>),
            ]}/>}
    {tab === 'reviews' && <GuestReviews key={str(guest.id)} guestId={str(guest.id)} refreshKey={refreshKey} onChanged={onChanged}/>}
  
    </>;
}
export function GuestWorkspace() {
    const { t } = useLocale();
    const tr = (en: string, vi: string) => t(L(en, vi));
    const [view, setView] = useState<'guests' | 'reviews'>('guests');
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState('');
    const [tab, setTab] = useState<ProfileTab>('overview');
    const [refreshKey, setRefreshKey] = useState(0);
    const query = useDebouncedText(search.slice(0, 180));
    const directory = usePagedData(view === 'guests' ? '/admin/guests' : null, { search: query });
    const selectedId = str((directory.items.find(row => str(row.id) === selected) ?? directory.items[0])?.id);
    const profile = useData<Row>(view === 'guests' && selectedId ? `/admin/guests/${pathId(selectedId)}` : null, { refreshKey });
    const refresh = () => { directory.reload(); setRefreshKey(value => value + 1); };
    const select = (id: string) => { setSelected(id); setTab('overview'); };
    return <TablePaginationScope>
      <div className="page-stack guest-workspace">
    <PageHeader title={tr('Guests & reviews', 'Khách hàng & đánh giá')} description={tr('Manage guest relationships and verified stay experiences.', 'Quản lý hồ sơ khách hàng và đánh giá lưu trú xác thực.')} action={<Button type="button" variant="secondary" icon="refresh" onClick={refresh}>{tr('Refresh', 'Tải lại')}</Button>}/>
    <div className="guest-main-tabs" aria-label={tr('Guest workspace views', 'Khu vực quản lý khách hàng')}>
      <button type="button" aria-pressed={view === 'guests'} className={view === 'guests' ? 'active' : ''} onClick={() => setView('guests')}>
              <Icon name="users" size={18}/>
              {tr('Guest directory', 'Danh sách khách')}
            </button>
      <button type="button" aria-pressed={view === 'reviews'} className={view === 'reviews' ? 'active' : ''} onClick={() => setView('reviews')}>
              <Icon name="star" size={18}/>
              {tr('Reviews', 'Đánh giá')}
            </button>
    
        </div>
    {view === 'guests' ? <div className="guest-master-detail">
      <Card className="guest-directory-panel" title={tr('Guest directory', 'Danh sách khách')} action={<span className="guest-count">{directory.pagination.totalItems}</span>}>
        <SearchBox value={search} onChange={value => { setSearch(value); setSelected(''); setTab('overview'); }} placeholder={tr('Search name or email…', 'Tìm tên hoặc email…')}/>
        {directory.refreshFailed && <p className="field-help" role="alert">{tr('Refresh failed. Try again.', 'Không tải được dữ liệu mới. Thử lại.')}</p>}
        <div className="guest-directory-list">
          {directory.loading ? <LoadingRegion className="guest-directory-loading">{Array.from({ length: 5 }, (_, i) => <div className="guest-directory-row" key={i}>
                        <Skeleton width="36px"/>
                        <div><Skeleton width="80%"/><Skeleton width="55%"/></div>
                      </div>)}</LoadingRegion> : directory.failed ? <Button variant="secondary" onClick={directory.reload}>{tr('Unable to load. Retry', 'Không tải được. Thử lại')}</Button> : directory.items.length ? directory.items.map(guest => <button key={str(guest.id)} type="button" className={`guest-directory-row${str(guest.id) === selectedId ? ' active' : ''}`} aria-pressed={str(guest.id) === selectedId} onClick={() => select(str(guest.id))}>
                      <Avatar name={guest.name}/>
                      <div className="guest-directory-identity">
                        <strong>{str(guest.name) || '—'}</strong>
                        <small>{str(guest.email) || str(guest.phone) || '—'}</small>
                        <span>{num(guest.stays)} {tr('completed stays', 'lưu trú hoàn tất')} · {rows(guest.bookings).length} {tr('bookings', 'đặt phòng')}</span>
                      </div>
                      <Icon name="chevron" size={15}/>
                    </button>) : <Empty message={tr('No guests found.', 'Không tìm thấy khách.')}/>}
        </div>
        <LedgerPagination {...directory.pagination} onPage={page => { select(''); directory.pagination.onPage(page); }} onPageSize={size => { select(''); directory.pagination.onPageSize(size); }}/>
      
            </Card>
      <Card className="guest-profile-panel">
        {profile.refreshFailed && <p role="alert" className="field-help">{tr('Profile refresh failed. Showing last loaded data.', 'Không tải được hồ sơ mới. Đang hiển thị dữ liệu đã tải.')}</p>}
        {selectedId ? <DataState {...profile}>{profile.data && <GuestProfile guest={profile.data} tab={tab} onTab={setTab} refreshKey={refreshKey} onChanged={refresh}/>}</DataState> : <Empty message={directory.loading ? tr('Loading guest directory…', 'Đang tải danh sách khách…') : tr('Select a guest to view their profile.', 'Chọn khách để xem hồ sơ.')}/>}
      </Card>
    
        </div> : <Card title={tr('Verified stay reviews', 'Đánh giá lưu trú xác thực')} subtitle={tr('Manage guest feedback, hotel responses and publication.', 'Quản lý đánh giá, phản hồi và hiển thị trên website.')}>
          <GuestReviews refreshKey={refreshKey} onChanged={refresh}/>
        </Card>}
  
      </div>
    </TablePaginationScope>;
}

import { folioAvailability } from '../lib/folio-availability';
import { FolioAction, FolioSection } from './payment-folio';
import { useBookingPresence, useRealtime } from '../lib/realtime';
import { FrontDeskIcon, checkoutDeadline, useFrontDeskHeight } from './front-desk-visuals';
import { AssignRoomDialog } from './assign-room-dialog';
import { RemoteSelect } from '../components/remote-select';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { mergePricingRates } from '../lib/pricing-table';
import { displayPickerValue, hotelNow, nextPickerValue } from '../lib/date-picker';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LedgerPagination } from '../components/ledger-pagination';
import { ExtendStayDialog } from './extend-stay-dialog';
import { FrontDeskDetail, FrontDeskGuest, NoShowDialog, type FrontDeskTab } from './front-desk-detail';
import { Badge, Button, Card, Icon, IconAction, Metric, Modal, NativeSelect, PageHeader, SearchBox, TablePaginationScope, TextInput } from '../components/ui';
import { useAdminAuth } from '../lib/admin-auth';
import { L, nav, type Localized } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { Cash, DataState, RowActions, StatusValue, Table, col, createDeleteAction, date, displayDate, field, num, obj, options, pathId, plusDays, rows, str, today, useAction, useData, useDebouncedText, usePagedData, type Action, type Field, type Row, type Values } from './business-ui';
const rcode = (r: Row) => str(r.code);
const text = (r: Row, key: string) => str(r[key]);
const amountField = field('amountVnd', 'Amount (VND)', 'Số tiền (VND)', { kind: 'money', min: 1, max: 2000000000 });
const reason = field('reason', 'Reason', 'Lý do', { kind: 'textarea', maxLength: 300 });
const dateFields = () => [field('checkIn', 'Check-in', 'Nhận phòng', { kind: 'date', initial: today() }), field('checkOut', 'Check-out', 'Trả phòng', { kind: 'date', initial: plusDays(today(), 1) })];
const statusCol = (key: string, en: string, vi: string) => col(key, en, vi, r => <StatusValue value={r[key]} />);
const cashCol = (key: string, en: string, vi: string) => col(key, en, vi, r => <Cash value={r[key]} />);
const dateCol = (key: string, en: string, vi: string) => col(key, en, vi, r => key.endsWith('At') && str(r[key]) && Number.isFinite(new Date(str(r[key])).valueOf()) ? displayDate(hotelNow(new Date(str(r[key])))) : displayDate(r[key]));
const dateTimeCol = (key: string, en: string, vi: string) => col(key, en, vi, r => {
  const instant = new Date(str(r[key]));
  return Number.isFinite(instant.valueOf()) ? displayPickerValue(hotelNow(instant), true) : '—';
});
const roomName = (r: Row, vi: boolean) => str(r[vi ? 'nameVi' : 'nameEn']) || str(r.nameEn) || str(r.code);
const own = (v: Values, fields: Field[]) => Object.fromEntries(fields.filter(f => v[f.key] !== '' || f.required !== false).map(f => [f.key, (f.kind === 'number' || f.kind === 'money') ? Number(v[f.key]) : f.kind === 'datetime-local' ? new Date(`${v[f.key]}+07:00`).toISOString() : v[f.key]]));
function useOps(reload: () => void) {
  const { api, user } = useAdminAuth();
  const { t, language } = useLocale();
  const { open, dialog, actionState } = useAction(reload);
  const manager = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const action = (title: Localized, path: string, method: string, fields: Field[] = [], map?: (v: Values, id: string) => unknown, detail?: Localized, danger = false) => open({ title, fields, detail, danger, bookingCode: path.match(/\/reservations\/(DGH-[A-Z0-9-]+)(?:\/|$)/)?.[1], presenceOperation: path.endsWith('/check-in') ? 'check-in' : path.endsWith('/check-out') ? 'check-out' : path.endsWith('/assign-room') ? 'assign' : path.includes('refund') ? 'refund' : path.includes('payment') ? 'payment' : 'edit', run: (v, id) => api(path, { method, body: map ? map(v, id) : own(v, fields) }) });
  return { api, t, actionState, vi: language === 'vi', manager, action, dialog, open };
}
function Frame({ path, reload, action, children }: {
  path: string;
  reload: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return <TablePaginationScope><div className="page-stack">
    <PageHeader title={t(nav.find(n => n.path === path)!.label)} action={<RowActions>
      <Button variant="secondary" icon="refresh" onClick={reload}>
        {t(L('Refresh', 'Tải lại'))}
      </Button>
      {action}
    </RowActions>} />
    {children}
  </div></TablePaginationScope>;
}
function Act({ label, onClick, danger = false }: {
  label: Localized;
  onClick: () => void;
  danger?: boolean;
}) {
  const { t } = useLocale();
  return <Button variant={danger ? 'danger' : 'secondary'} onClick={onClick}>
    {t(label)}
  </Button>;
}
function Hotel() {
  const d = useData<Row>('/admin/hotel');
  const inquiries = usePagedData('/admin/hotel/inquiries');
  const o = useOps(() => {
    d.reload();
    inquiries.reload();
  });
  const f = (key: string, en: string, vi: string, kind: Field['kind'] = 'text', maxLength = 120) => field(key, en, vi, { kind, maxLength, initial: str(d.data?.[key]), required: false });
  const fields = [
    f('nameEn', 'Hotel name (EN)', 'Tên khách sạn (EN)'),
    f('nameVi', 'Hotel name (VI)', 'Tên khách sạn (VI)'),
    f('email', 'Contact email', 'Email liên hệ', 'email', 180),
    f('phone', 'Phone', 'Điện thoại', 'text', 32),
    f('address', 'Address', 'Địa chỉ', 'text', 300),
    f('descriptionEn', 'Description (EN)', 'Mô tả (EN)', 'textarea', 2000),
    f('descriptionVi', 'Description (VI)', 'Mô tả (VI)', 'textarea', 2000)
  ];
  return <Frame path="/hotel" reload={() => {
    d.reload();
    inquiries.reload();
  }}>
    <DataState {...d}>
      <Card title={o.t(L('Property information', 'Thông tin khách sạn'))} action={<Act label={L('Edit', 'Chỉnh sửa')} onClick={() => o.action(L('Edit hotel', 'Chỉnh sửa khách sạn'), '/admin/hotel', 'PATCH', fields, v => Object.fromEntries(Object.entries(v).filter(([k, val]) => k !== 'email' || val !== '')))} />}>
        <div className="live-details">
          {fields.map(f => <div key={f.key}>
            <span>
              {o.t(f.label)}
            </span>
            <strong>
              {str(d.data?.[f.key]) || '—'}
            </strong>
          </div>)}
          <div>
            <span>
              {o.t(L('Check-in / Check-out', 'Nhận / trả phòng'))}
            </span>
            <strong>{str(d.data?.checkInTime)} / {str(d.data?.checkOutTime)}</strong>
          </div>
        </div>
      </Card>
    </DataState>
    <DataState {...inquiries}>
      <Card title={o.t(L('Guest enquiries', 'Liên hệ của khách'))}>
        <Table data={inquiries.items} pagination={inquiries.pagination} columns={[
          col('name', 'Name', 'Họ tên'),
          col('email', 'Email', 'Email'),
          col('topic', 'Subject', 'Chủ đề'),
          col('message', 'Message', 'Nội dung'),
          dateCol('createdAt', 'Received', 'Ngày nhận'),
          col('resolved', 'Handled', 'Đã xử lý', r => o.t(r.resolved ? L('Yes', 'Có') : L('No', 'Không'))),
          col('actions', 'Actions', 'Thao tác', r => !r.resolved && <Act label={L('Mark handled', 'Đánh dấu đã xử lý')} onClick={() => o.action(L('Mark enquiry handled', 'Đánh dấu đã xử lý'), `/admin/hotel/inquiries/${pathId(r.id)}/resolve`, 'PATCH', [], undefined, L('Mark this guest enquiry as handled.', 'Đánh dấu liên hệ này đã được xử lý.'))} />)
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
function RoomTypes() {
  const d = useData<Row[]>('/admin/room-types');
  const o = useOps(d.reload);
  const fields = (r: Row = {}) => [
    field('nameEn', 'Name (EN)', 'Tên (EN)', { initial: text(r, 'nameEn'), maxLength: 100 }),
    field('nameVi', 'Name (VI)', 'Tên (VI)', { initial: text(r, 'nameVi'), maxLength: 100 }),
    field('maxGuests', 'Maximum guests', 'Số khách tối đa', { kind: 'number', min: 1, max: 20, initial: num(r.maxGuests) || 2 }),
    ...(r.code ? [] : [{ ...amountField, key: 'baseRateVnd', label: L('Base nightly rate (VND)', 'Giá cơ bản / đêm (VND)') }]),
    field('sizeSqm', 'Size (m²)', 'Diện tích (m²)', { kind: 'number', min: 1, max: 10000, required: false, initial: text(r, 'sizeSqm') }),
    ...['beds', 'view', 'description'].flatMap(k => ['En', 'Vi'].map(l => field(k + l, `${k} (${l.toUpperCase()})`, `${k === 'beds' ? 'Giường' : k === 'view' ? 'Tầm nhìn' : 'Mô tả'} (${l.toUpperCase()})`, { initial: text(r, k + l), required: false, kind: k === 'description' ? 'textarea' : 'text', maxLength: k === 'description' ? 2000 : 100 }))),
    field('amenities', 'Amenities (one per line)', 'Tiện nghi (mỗi dòng một mục)', { kind: 'textarea', required: false, initial: Array.isArray(r.amenities) ? r.amenities.join('\n') : '' }),
    field('imageUrls', 'Room photos', 'Ảnh phòng', { kind: 'images', required: false, initial: Array.isArray(r.imageUrls) ? r.imageUrls.join('\n') : '' }),
    field('isPublished', 'Published', 'Công khai', { kind: 'check', required: false, initial: Boolean(r.isPublished) })
  ];
  const save = (r: Row = {}) => {
    const f = fields(r);
    o.action(r.code ? L('Edit room type', 'Sửa hạng phòng') : L('Add room type', 'Thêm hạng phòng'), `/admin/room-types${r.code ? '/' + pathId(r.code) : ''}`, r.code ? 'PATCH' : 'POST', f, v => ({ ...own(v, f), amenities: str(v.amenities).split('\n').map(x => x.trim()).filter(Boolean), imageUrls: str(v.imageUrls).split('\n').map(x => x.trim()).filter(Boolean) }));
  };
  return <Frame path="/room-types" reload={d.reload} action={<Button icon="plus" onClick={() => save()}>
    {o.t(L('Add room type', 'Thêm hạng phòng'))}
  </Button>}>
    <DataState {...d}>
      <Card>
        <Table pinnedFirst data={rows(d.data)} columns={[
          col('code', 'Code', 'Mã'),
          col('name', 'Room type', 'Hạng phòng', r => roomName(r, o.vi)),
          col('maxGuests', 'Guests', 'Số khách'),
          col('sizeSqm', 'Size (m²)', 'Diện tích (m²)'),
          cashCol('baseRateVnd', 'Base rate', 'Giá cơ bản'),
          col('count', 'Physical rooms', 'Phòng vật lý', r => num(obj(r._count).physicalRooms)),
          col('isPublished', 'Status', 'Trạng thái', r => <Badge tone={r.isPublished ? 'success' : 'neutral'}>
            {o.t(r.isPublished ? L('Published', 'Công khai') : L('Draft', 'Bản nháp'))}
          </Badge>),
          col('action', 'Actions', 'Thao tác', r => <IconAction name="edit" label={o.t(L('Edit', 'Sửa'))} onClick={() => save(r)} />)
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
function Physical() {
  const d = useData<Row[]>('/admin/physical-rooms');
  const o = useOps(d.reload);
  return <Frame path="/physical-rooms" reload={() => {
    d.reload();
  }} action={<Button icon="plus" onClick={() => o.action(L('Add physical room', 'Thêm phòng vật lý'), '/admin/physical-rooms', 'POST', [field('number', 'Room number', 'Số phòng', { maxLength: 20 }), field('roomTypeCode', 'Room type', 'Hạng phòng', { kind: 'select', optionSource: 'room-types' }), field('floor', 'Floor', 'Tầng', { kind: 'number', min: 0, max: 200 })])}>
    {o.t(L('Add room', 'Thêm phòng'))}
  </Button>}>
    <DataState {...d}>
      <Card>
        <Table pinnedFirst data={rows(d.data)} columns={[
          col('number', 'Room', 'Phòng'),
          col('floor', 'Floor', 'Tầng'),
          col('type', 'Room type', 'Hạng phòng', r => roomName(obj(r.roomType), o.vi)),
          statusCol('cleaningStatus', 'Housekeeping', 'Buồng phòng'),
          col('sellable', 'Sellable', 'Mở bán', r => o.t(r.sellable ? L('Yes', 'Có') : L('No', 'Không'))),
          col('actions', 'Actions', 'Thao tác', r => <Act label={r.sellable ? L('Stop selling', 'Ngừng bán') : L('Enable selling', 'Mở bán')} onClick={() => o.action(L('Update room availability', 'Cập nhật mở bán'), `/admin/physical-rooms/${pathId(r.number)}`, 'PATCH', [], () => ({ sellable: !r.sellable }), r.sellable ? L(`Stop selling room ${str(r.number)}? Existing reservations may prevent this action.`, `Ngừng bán phòng ${str(r.number)}? Đặt phòng hiện tại có thể ngăn thao tác này.`) : L(`Enable room ${str(r.number)} for new bookings?`, `Mở bán phòng ${str(r.number)} cho đặt phòng mới?`))} />)
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
function Inventory() {
  const [from, setFrom] = useState(today());
  const [length, setLength] = useState(7);
  const to = plusDays(from, length);
  const d = useData<Row>(`/admin/inventory?checkIn=${from}&checkOut=${to}`);
  const o = useOps(d.reload);
  const rooms = rows(d.data?.rooms), bookings = rows(d.data?.bookings), blocks = rows(d.data?.blocks);
  const days = Array.from({ length }, (_, i) => plusDays(from, i));
  const [search, setSearch] = useState('');
  const cell = (r: Row, day: string) => {
    const b = bookings.find(b => b.roomId === r.id && ((date(b.checkIn) <= day && day < date(b.checkOut)) || (b.status === 'CHECKED_IN' && date(b.checkOut) <= today() && day >= today())));
    const block = blocks.find(b => b.roomId === r.id && date(b.startDate) <= day && day < date(b.endDate));
    const state = block ? 'MAINTENANCE' : b ? str(b.status) : !r.sellable ? 'BLOCKED' : day === today() && r.cleaningStatus === 'DIRTY' ? 'DIRTY' : 'AVAILABLE';
    return <span className={`live-slot live-slot-${state.toLowerCase()}`} title={str(b?.code) || str(block?.reason) || o.t(L('Room status', 'Trạng thái phòng'))}>
      <StatusValue value={state} />
    </span>;
  };
  return <Frame path="/inventory" reload={d.reload} action={o.manager && <Button icon="plus" disabled={!rooms.length} onClick={() => o.action(L('Block room for maintenance', 'Chặn phòng bảo trì'), '/admin/inventory/blocks', 'POST', [
    field('roomNumber', 'Room', 'Phòng', { kind: 'select', optionSource: 'physical-rooms' }),
    field('startDate', 'From', 'Từ ngày', { kind: 'date', initial: from }),
    field('endDate', 'Until (exclusive)', 'Đến ngày (không bao gồm)', { kind: 'date', initial: plusDays(from, 1) }),
    reason
  ])}>
    {o.t(L('Maintenance block', 'Chặn bảo trì'))}
  </Button>}>
    <Card>
      <div className="table-toolbar">
        <Button variant="secondary" onClick={() => setFrom(plusDays(from, -length))}>←</Button>
        <TextInput type="date" value={from} onChange={e => {
          if (e.target.value)
            setFrom(e.target.value);
        }} />
        <Button variant="secondary" onClick={() => setFrom(plusDays(from, length))}>→</Button>
        <NativeSelect value={String(length)} choices={[{ value: '7', label: '7 ' + o.t(L('days', 'ngày')) }, { value: '14', label: '14 ' + o.t(L('days', 'ngày')) }]} onChange={e => setLength(Number(e.target.value))} />
        <SearchBox value={search} onChange={setSearch} placeholder={o.t(L('Search room', 'Tìm phòng'))} />
      </div>
    </Card>
    <DataState {...d}>
      <Card title={o.t(L('Inventory calendar', 'Lịch tồn phòng'))}>
        <Table pinnedFirst resetKey={`${from}:${length}:${search}`} data={rooms.filter(r => str(r.number).includes(search))} columns={[col('number', 'Room', 'Phòng'), ...days.map(day => col(day, displayDate(day).slice(0, 5), displayDate(day).slice(0, 5), r => cell(r, day)))]} />
      </Card>
      <Card title={o.t(L('Maintenance blocks', 'Lịch bảo trì'))}>
        <Table pinnedFirst data={blocks} columns={[
          col('room', 'Room', 'Phòng', r => str(rooms.find(x => x.id === r.roomId)?.number)),
          dateCol('startDate', 'From', 'Từ ngày'),
          dateCol('endDate', 'Until', 'Đến ngày'),
          col('reason', 'Reason', 'Lý do'),
          ...(o.manager ? [col('actions', 'Actions', 'Thao tác', r => <Act danger label={L('Remove block', 'Bỏ chặn')} onClick={() => o.action(L('Remove maintenance block', 'Bỏ chặn bảo trì'), `/admin/inventory/blocks/${pathId(r.id)}`, 'DELETE', [], undefined, L('This will release the blocked dates.', 'Các ngày bị chặn sẽ được giải phóng.'), true)} />)] : [])
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
function Pricing() {
  const d = useData<Row>('/admin/pricing');
  const [tab, setTab] = useState('base');
  const [month, setMonth] = useState(today().slice(0, 7));
  const [selectedType, setSelectedType] = useState('');
  const [calendarDetail, setCalendarDetail] = useState<Row | null>(null);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('');
  const [optionsRevision, setOptionsRevision] = useState(0);
  const types = rows(d.data?.roomTypes);
  const code = types.some(r => rcode(r) === selectedType) ? selectedType : rcode(types[0] ?? {});
  const calendar = useData<Row[]>(tab === 'calendar' && code ? `/admin/pricing/calendar?roomTypeCode=${pathId(code)}&month=${pathId(month)}` : null);
  const reload = () => { d.reload(); calendar.reload(); setOptionsRevision(value => value + 1); };
  const o = useOps(reload);
  const weekend = obj(d.data?.weekend);
  // Keep legacy overrides accessible in the same table through their existing API.
  const rateRows = mergePricingRates(rows(d.data?.specialRates), rows(d.data?.dailyRates), types);
  const rateName = (r: Row) => r.legacyDaily ? o.t(L('Daily rate', 'Giá theo ngày')) : str(r.name);
  const feeOptions = [{ value: 'GUARANTEED_NIGHTS', label: L('Guaranteed room nights', 'Các đêm phòng được đảm bảo') }, { value: 'FIRST_NIGHT', label: L('First night', 'Đêm đầu') }, { value: 'FULL', label: L('Full room charge', 'Toàn bộ tiền phòng') }, { value: 'NONE', label: L('No fee', 'Không tính phí') }];
  const feeLabel = (value: unknown) => o.t(feeOptions.find(x => x.value === value)?.label ?? L('Unknown', 'Không xác định'));
  const editWeekend = () => o.action(L('Weekend pricing', 'Giá cuối tuần'), '/admin/pricing/weekend', 'PUT', [
    field('enabled', 'Enabled · Saturday and Sunday', 'Áp dụng · Thứ Bảy và Chủ nhật', { kind: 'check', required: false, initial: Boolean(weekend.enabled) }),
    field('surchargeVnd', 'Surcharge (VND)', 'Phụ thu (VND)', { kind: 'money', min: 0, initial: num(weekend.surchargeVnd) })
  ], undefined, L('The surcharge applies to future weekend nights unless a special rate exists.', 'Phụ thu áp dụng cho các đêm cuối tuần trong tương lai, trừ ngày có giá đặc biệt.'));
  const specialTypes = (r: Row) => rows(r.dailyRates).map(x => obj(x.roomType));
  const saveSpecial = (r?: Row) => {
    const assigned = r ? specialTypes(r) : [];
    const fields = [
      field('name', 'Rate name', 'Tên đợt giá', { maxLength: 120, initial: str(r?.name) }),
      field('roomTypeCode', 'Room type', 'Hạng phòng', { kind: 'select', choices: [{ value: '*', label: L(r ? 'Keep current group / all assigned rooms' : 'All room types', r ? 'Giữ nhóm hạng phòng hiện tại' : 'Tất cả hạng phòng') },], optionSource: 'room-types', initial: r ? assigned.length === 1 ? rcode(assigned[0]) : '*' : '' }),
      field('startDate', 'Start date', 'Từ ngày', { kind: 'date', minDate: today(), initial: r ? date(r.startDate) : today() }),
      field('endDate', 'End date (inclusive)', 'Đến ngày (bao gồm)', { kind: 'date', minDate: today(), initial: r ? date(r.endDate) : today() }),
      { ...amountField, initial: r ? num(r.amountVnd) : undefined }
    ];
    o.open({ title: r ? L('Edit special rate', 'Sửa giá đặc biệt') : L('Create special rate', 'Tạo giá đặc biệt'), fields, inclusiveEnd: true, pricingPreview: true, detail: L('Set a nightly price for every selected date. Special rates replace base and weekend prices.', 'Đặt giá mỗi đêm cho toàn bộ khoảng ngày. Giá đặc biệt thay thế giá cơ bản và cuối tuần.'), run: v => o.api(r ? `/admin/pricing/special-rates/${pathId(r.id)}` : '/admin/pricing/special-rates', { method: r ? 'PATCH' : 'POST', body: own(v, fields) }) });
  };
  const dayRate = (r: Row) => {
    const room = str(obj(r.roomType).code);
    o.action(L('Edit daily rate', 'Sửa giá theo ngày'), `/admin/pricing/room-types/${pathId(room)}/daily-rates`, 'POST', [{ ...amountField, initial: num(r.amountVnd) }], v => ({ date: date(r.date), amountVnd: Number(v.amountVnd) }), L(`Update the nightly price for ${displayDate(r.date)}.`, `Cập nhật giá đêm ${displayDate(r.date)}.`));
  };
  const shiftMonth = (delta: number) => {
    const value = new Date(`${month}-01T00:00:00Z`);
    value.setUTCMonth(value.getUTCMonth() + delta);
    setMonth(value.toISOString().slice(0, 7));
  };
  const calendarDays = rows(calendar.data);
  const firstDay = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  return <Frame path="/pricing" reload={reload}>
    <div className="compact-tabs" aria-label={o.t(L('Pricing sections', 'Các mục giá'))}>
      {[['base', 'Base rates', 'Giá cơ bản'], ['special', 'Special rates', 'Giá đặc biệt'], ['plans', 'Rate plans', 'Gói giá'], ['calendar', 'Rate calendar', 'Lịch giá']].map(([key, en, vi]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{o.t(L(en, vi))}</button>)}
    </div>
    <DataState {...d} shape={tab === 'plans' ? 'plans' : tab === 'calendar' ? 'calendar' : undefined}>
      {tab === 'base' && <>
        <Card title={o.t(L('Weekend pricing', 'Giá cuối tuần'))} action={<Act label={L('Edit settings', 'Chỉnh sửa')} onClick={editWeekend} />}>
          <div className="pricing-summary"><div><span>{o.t(L('Applicable days', 'Ngày áp dụng'))}</span><strong>{o.t(L('Saturday · Sunday', 'Thứ Bảy · Chủ nhật'))}</strong></div><div><span>{o.t(L('Surcharge / night', 'Phụ thu / đêm'))}</span><strong><Cash value={weekend.surchargeVnd} /></strong></div><div><span>{o.t(L('Status', 'Trạng thái'))}</span><strong>{o.t(weekend.enabled ? L('Enabled', 'Đang áp dụng') : L('Disabled', 'Đã tắt'))}</strong></div></div>
          <p className="pricing-note">{o.t(L('Special rates override both base rates and weekend surcharges.', 'Giá đặc biệt ưu tiên hơn giá cơ bản và phụ thu cuối tuần.'))}</p>
        </Card>
        <Card title={o.t(L('Room base rates', 'Giá cơ bản từng hạng phòng'))}><Table pinnedFirst data={types} columns={[
          col('code', 'Code', 'Mã'), col('name', 'Room type', 'Hạng phòng', r => roomName(r, o.vi)), cashCol('baseRateVnd', 'Weekday / night', 'Ngày thường / đêm'), col('weekend', 'Weekend / night', 'Cuối tuần / đêm', r => <Cash value={num(r.baseRateVnd) + (weekend.enabled ? num(weekend.surchargeVnd) : 0)} />), col('actions', 'Actions', 'Thao tác', r => <IconAction name="edit" label={o.t(L('Edit', 'Chỉnh sửa'))} onClick={() => o.action(L('Set base rate', 'Đặt giá cơ bản'), `/admin/pricing/room-types/${pathId(r.code)}/base-rate`, 'PUT', [{ ...amountField, initial: num(r.baseRateVnd) }], undefined, L('Update the future base price without changing existing reservations.', 'Cập nhật giá cơ bản, không đổi giá booking đã tạo.'))} />)
        ]} /></Card>
      </>}
      {tab === 'special' && <>
        <Card title={o.t(L('Special rate periods', 'Đợt giá đặc biệt'))} action={<Button icon="plus" disabled={!types.length} onClick={() => saveSpecial()}>{o.t(L('Add special rate', 'Thêm giá đặc biệt'))}</Button>}>
          <div className="table-toolbar"><SearchBox value={search} onChange={setSearch} placeholder={o.t(L('Search special rates', 'Tìm đợt giá'))} /><RemoteSelect source="room-types" refreshKey={optionsRevision} value={filterType} choices={[{ value: '', label: o.t(L('All room types', 'Tất cả hạng phòng')) }]} onChange={e => setFilterType(e.target.value)} /></div>
          <Table resetKey={`${search}:${filterType}`} data={rateRows.filter(r => rateName(r).toLowerCase().includes(search.toLowerCase()) && (!filterType || specialTypes(r).some(t => t.code === filterType)))} columns={[
            col('name', 'Rate name', 'Tên đợt giá', rateName),
            col('rooms', 'Room types', 'Hạng phòng', r => specialTypes(r).map(t => roomName(t, o.vi)).join(', ')),
            dateCol('startDate', 'Start', 'Bắt đầu'), dateCol('endDate', 'End (inclusive)', 'Kết thúc'), cashCol('amountVnd', 'Price / night', 'Giá / đêm'),
            col('actions', 'Actions', 'Thao tác', r => date(r.startDate) >= today() ? <RowActions>
              <IconAction name="edit" label={o.t(L('Edit rate', 'Sửa giá'))} onClick={() => r.legacyDaily ? dayRate(r) : saveSpecial(r)} />
              <IconAction name="trash" danger label={o.t(L('Delete rate', 'Xóa giá'))} onClick={() => o.open(createDeleteAction({
                title: r.legacyDaily ? L('Delete daily rate', 'Xóa giá theo ngày') : L('Delete special rate', 'Xóa giá đặc biệt'),
                target: r.legacyDaily ? `${roomName(specialTypes(r)[0] ?? {}, o.vi)} · ${displayDate(r.date)}` : str(r.name),
                run: () => o.api(r.legacyDaily ? `/admin/pricing/room-types/${pathId(obj(r.roomType).code)}/daily-rates/${pathId(date(r.date))}` : `/admin/pricing/special-rates/${pathId(r.id)}`, { method: 'DELETE' })
              }))} />
            </RowActions> : '—')
          ]} />
        </Card>
      </>}
      {tab === 'plans' && <div className="pricing-plan-grid">{rows(d.data?.plans).map(r => <Card key={rcode(r)} title={o.t(L(r.code === 'FLEXIBLE' ? 'Flexible' : 'Non-refundable', r.code === 'FLEXIBLE' ? 'Linh hoạt' : 'Không hoàn tiền'))}>
        <div className="pricing-plan-discount">{num(r.discountPercent)}%</div><p className="pricing-note">{o.t(L('Room rate discount', 'Giảm giá phòng'))}</p>
        <div className="pricing-policy-list"><div><span>{o.t(L('Prepayment', 'Trả trước'))}</span><strong>{o.t(r.code === 'FLEXIBLE' ? L('First night or full', 'Cọc đêm đầu hoặc toàn bộ') : L('Full payment', 'Thanh toán toàn bộ'))}</strong></div><div><span>{o.t(L('Balance due', 'Thu số dư'))}</span><strong>{o.t(r.code === 'FLEXIBLE' ? L('At check-out', 'Khi trả phòng') : L('Not applicable', 'Không áp dụng'))}</strong></div><div><span>{o.t(L('Arrival deadline', 'Hạn đến'))}</span><strong>{o.t(L('24 hours without contact', '24 giờ nếu không liên hệ'))}</strong></div><div><span>{o.t(L('Late arrival with notice', 'Báo trước đến muộn'))}</span><strong>{o.t(r.code === 'FLEXIBLE' ? L('Paid room nights', 'Theo số đêm đã thanh toán') : L('Until original check-out', 'Đến giờ trả phòng đã đặt'))}</strong></div><div><span>{o.t(L('Free cancellation', 'Miễn phí hủy'))}</span><strong>{r.freeCancellationHours == null ? o.t(L('Not available', 'Không áp dụng')) : `${r.freeCancellationHours} ${o.t(L('hours before check-in', 'giờ trước nhận phòng'))}`}</strong></div><div><span>{o.t(L('Late cancellation', 'Hủy muộn'))}</span><strong>{feeLabel(r.lateFee)}</strong></div><div><span>{o.t(L('No-show fee', 'Phí không đến'))}</span><strong>{feeLabel(r.noShowFee)}</strong></div><div><span>{o.t(L('Status', 'Trạng thái'))}</span><strong>{o.t(r.active ? L('Active', 'Hoạt động') : L('Inactive', 'Đã tắt'))}</strong></div></div>
      </Card>)}</div>}
      {tab === 'calendar' && <Card title={o.t(L('Rate calendar', 'Lịch giá'))}>
        <div className="pricing-calendar-toolbar"><div className="live-actions"><Button variant="secondary" onClick={() => shiftMonth(-1)}>←</Button><strong>{month.split('-').reverse().join('/')}</strong><Button variant="secondary" onClick={() => shiftMonth(1)}>→</Button></div><RemoteSelect source="room-types" refreshKey={optionsRevision} value={code} onChange={e => setSelectedType(e.target.value)} /></div>
        <p className="pricing-note">{o.t(L('Flexible nightly price preview, not historical booking revenue.', 'Xem trước giá Linh hoạt mỗi đêm, không phải doanh thu booking lịch sử.'))}</p>
        <div className="pricing-legend">{[['BASE', 'Base', 'Cơ bản'], ['WEEKEND', 'Weekend', 'Cuối tuần'], ['SPECIAL', 'Special', 'Đặc biệt']].map(([key, en, vi]) => <span key={key} className={`pricing-cell-${key.toLowerCase()}`}>{o.t(L(en, vi))}</span>)}</div>
        {code ? <DataState {...calendar} shape="calendar"><div className="pricing-calendar-scroll"><div className="pricing-calendar">
          {(o.vi ? ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] : ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']).map(day => <span key={day} className="pricing-weekday">{day}</span>)}
          {Array.from({ length: firstDay }, (_, i) => <div key={`empty-${i}`} />)}
          {calendarDays.map(r => <button type="button" className={`pricing-day pricing-cell-${str(r.source).toLowerCase()}`} key={str(r.date)} onClick={() => setCalendarDetail(r)}><span>{date(r.date).slice(-2)}</span><strong><Cash value={r.flexibleVnd} /></strong></button>)}
        </div></div></DataState> : <p>{o.t(L('No room types.', 'Chưa có hạng phòng.'))}</p>}
      </Card>}
    </DataState>{o.dialog}
    {calendarDetail && <Modal title={o.t(L('Nightly rate', 'Giá mỗi đêm'))} onClose={() => setCalendarDetail(null)} footer={<Button onClick={() => setCalendarDetail(null)}>{o.t(L('Close', 'Đóng'))}</Button>}>
      <div className="pricing-policy-list"><p className="action-description">{displayDate(calendarDetail.date)} · {roomName(types.find(r => rcode(r) === code) ?? {}, o.vi)}</p>
        {[[L('Base rate', 'Giá cơ bản'), 'baseRateVnd'], [L('Weekend surcharge (if no special rate)', 'Phụ thu cuối tuần (nếu không có giá đặc biệt)'), 'weekendSurchargeVnd'], [L('Special rate', 'Giá đặc biệt'), 'specialRateVnd'], [L('Applied rate before discount', 'Giá áp dụng trước giảm'), 'amountVnd'], [L('Flexible', 'Linh hoạt'), 'flexibleVnd'], [L('Non-refundable', 'Không hoàn tiền'), 'nonRefundableVnd']].map(([label, key]) => <div key={String(key)}><span>{o.t(label as Localized)}</span><strong>{calendarDetail[String(key)] == null ? '—' : <Cash value={calendarDetail[String(key)]} />}</strong></div>)}
        {str(calendarDetail.name) && <p className="pricing-note">{str(calendarDetail.name)}</p>}</div>
    </Modal>}
  </Frame>;
}
const bookingCols = [
  col('code', 'Reference', 'Mã đặt phòng'),
  col('guest', 'Guest', 'Khách', r => str(obj(r.guest).name)),
  col('roomType', 'Room type', 'Hạng phòng', r => str(obj(r.roomType).nameEn) || str(obj(r.roomType).code)),
  col('room', 'Room', 'Phòng', r => str(obj(r.room).number)),
  dateCol('checkIn', 'Check-in', 'Nhận phòng'),
  dateCol('checkOut', 'Check-out', 'Trả phòng'),
  statusCol('status', 'Status', 'Trạng thái'),
  cashCol('totalVnd', 'Total', 'Tổng tiền'),
  col('payment', 'Payment', 'Thanh toán', r => <StatusValue value={num(r.balanceVnd) < 0 ? 'REFUND_PENDING' : num(r.paidVnd) <= 0 ? 'UNPAID' : num(r.balanceVnd) <= 0 ? 'PAID' : 'PARTIALLY_PAID'} />),
  cashCol('paidVnd', 'Paid', 'Đã thu'), cashCol('balanceVnd', 'Balance', 'Số dư')
];
function Reservations() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const debouncedSearch = useDebouncedText(search);
  const d = usePagedData('/admin/reservations', { search: debouncedSearch, status, payment: paymentFilter });
  const [detail, setDetail] = useState(() => new URLSearchParams(window.location.search).get('reservation') ?? '');
  useEffect(() => { const fn = () => setDetail(new URLSearchParams(window.location.search).get('reservation') ?? ''); window.addEventListener('dgh:route-target', fn); return () => window.removeEventListener('dgh:route-target', fn); }, []);
  const selected = useData<Row>(detail ? `/admin/reservations/${pathId(detail)}` : null);
  const o = useOps(() => {
    d.reload();
    selected.reload();
  });
  const peers = useBookingPresence(o.actionState?.bookingCode || detail, o.actionState?.presenceOperation ?? 'viewing');
  const createFields = [
    field('roomTypeCode', 'Room type', 'Hạng phòng', { kind: 'select', optionSource: 'published-room-types' }),
    field('adults', 'Adults', 'Người lớn', { kind: 'number', min: 1, max: 20, initial: 2 }),
    field('children', 'Children', 'Trẻ em', { kind: 'number', min: 0, max: 20, initial: 0 }),
    field('guestName', 'Guest name', 'Tên khách', { maxLength: 120 }),
    field('guestEmail', 'Email', 'Email', { kind: 'email' }),
    field('guestPhone', 'Phone', 'Điện thoại', { required: false, maxLength: 32 }),
    ...dateFields(),
    field('specialRequests', 'Special requests', 'Yêu cầu đặc biệt', { required: false, kind: 'textarea', maxLength: 500 }),
    field('ratePlan', 'Rate plan', 'Gói giá', { kind: 'select', initial: 'FLEXIBLE', choices: options(['FLEXIBLE', 'NON_REFUNDABLE']) }),
    field('guaranteeMode', 'Reservation mode', 'Hình thức đặt', { kind: 'select', initial: 'PAY_AT_HOTEL', choices: [{ value: 'PAY_AT_HOTEL', label: L('Confirmed – pay at hotel', 'Xác nhận – trả tại khách sạn') }, { value: 'HOLD', label: L('15-minute hold', 'Giữ chỗ 15 phút') }] }),
    field('promotionCode', 'Promotion code', 'Mã ưu đãi', { required: false }),
    field('acceptedTerms', 'Guest agreed to the booking terms', 'Khách đã đồng ý điều khoản', { kind: 'check' })
  ];
  const create = () => o.open({
    title: L('Create reservation', 'Tạo đặt phòng'), fields: createFields, detail: L('Create a reservation using current room availability and rate policies. Confirm the selected terms with the guest.', 'Tạo đặt phòng theo tồn phòng và gói giá hiện tại. Xác nhận điều khoản đã chọn với khách.'), run: async (v, id) => {
      const payload = own(v, createFields);
      if (payload.promotionCode)
        payload.promotionCode = str(payload.promotionCode).trim().toUpperCase();
      await o.api('/admin/reservations', { method: 'POST', body: { ...payload, ...(payload.ratePlan === 'NON_REFUNDABLE' ? { guaranteeMode: 'HOLD' } : {}), clientRequestId: id } });
    }
  });
  const actions = (r: Row) => <RowActions>
    <Act label={L('Details', 'Chi tiết')} onClick={() => setDetail(rcode(r))} />
    {r.status === 'PENDING' && !r.paymentOrder && <Act label={L('Confirm hold', 'Xác nhận giữ chỗ')} onClick={() => o.action(L('Confirm reservation', 'Xác nhận đặt phòng'), `/admin/reservations/${pathId(r.code)}/confirm`, 'POST', [], undefined, L('Confirm only after verifying the guarantee.', 'Chỉ xác nhận sau khi kiểm tra bảo đảm.'))} />}
    {o.manager && r.status === 'CONFIRMED' && <Act danger label={L('Hotel cancellation', 'Khách sạn hủy')} onClick={() => o.action(L('Cancel on behalf of hotel', 'Hủy do khách sạn'), `/admin/reservations/${pathId(r.code)}/hotel-cancel`, 'POST', [reason], undefined, L('Waive all cancellation charges; any received payment becomes refundable.', 'Miễn toàn bộ phí hủy; khoản đã thu cần được hoàn lại.'), true)} />}
    {['PENDING', 'CONFIRMED'].includes(str(r.status)) && r.canCancel !== false && <Act danger label={L('Cancel', 'Hủy')} onClick={() => o.action(L('Cancel reservation', 'Hủy đặt phòng'), `/admin/reservations/${pathId(r.code)}/cancel`, 'POST', [reason], undefined, L('Cancellation fees are calculated by the server. Refunds are separate.', 'Phí hủy do máy chủ tính. Hoàn tiền là giao dịch riêng.'), true)} />}
  </RowActions>;
  return <Frame path="/reservations" reload={() => { d.reload(); }} action={<Button icon="plus" onClick={create}>
    {o.t(L('New reservation', 'Tạo đặt phòng'))}
  </Button>}>
    <Card>
      <div className="table-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder={o.t(L('Search booking or guest', 'Tìm mã đặt hoặc tên khách'))} />
        <NativeSelect value={status} choices={[{ value: '', label: o.t(L('All statuses', 'Tất cả trạng thái')) }, ...options(['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW', 'EXPIRED']).map(x => ({ value: x.value, label: o.t(x.label) }))]} onChange={e => setStatus(e.target.value)} />
      </div>
      <NativeSelect label={o.t(L('Payment status', 'Trạng thái thanh toán'))} value={paymentFilter} choices={[{ value: '', label: o.t(L('All payments', 'Tất cả thanh toán')) }, ...options(['UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUND_PENDING']).map(x => ({ value: x.value, label: o.t(x.label) }))]} onChange={e => setPaymentFilter(e.target.value)} />
      <DataState {...d}><Table pinnedFirst data={d.items} pagination={d.pagination} columns={[...bookingCols, col('actions', 'Actions', 'Thao tác', actions)]} /></DataState>
    </Card>
    {!!peers.length && <div className="fd-presence"><Icon name="users" />{o.t(L('Staff also viewing / editing', 'Nhân viên đang cùng xem / thao tác'))}: {peers.map(peer => peer.name).join(', ')}</div>}
    {detail && <DataState {...selected}>
      <Card title={`${o.t(L('Reservation', 'Đặt phòng'))} ${detail}`} action={<Act label={L('Close', 'Đóng')} onClick={() => setDetail('')} />}>
        <div className="live-details">
          {bookingCols.map(c => <div key={c.key}>
            <span>
              {o.t(c.label)}
            </span>
            <strong>
              {c.render?.(obj(selected.data)) ?? str(selected.data?.[c.key])}
            </strong>
          </div>)}
          {Boolean(selected.data?.paymentPolicySnapshot) && <div>
            <span>{o.t(L('Balance due', 'Thu số dư'))}</span>
            <strong>{o.t(obj(selected.data?.paymentPolicySnapshot).balanceDue === 'CHECK_OUT' ? L('At check-out', 'Khi trả phòng') : L('At check-in', 'Khi nhận phòng'))}</strong>
          </div>}
          <div>
            <span>
              {o.t(L('Special requests', 'Yêu cầu đặc biệt'))}
            </span>
            <strong>
              {str(selected.data?.specialRequests) || '—'}
            </strong>
          </div>
        </div>
      </Card>
    </DataState>}
    {o.dialog}
  </Frame>;
}
function FrontDesk() {
  const [tab, setTab] = useState<FrontDeskTab>('arrivals');
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('reservation') ?? '');
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get('reservation') ?? '');
  useEffect(() => { const fn = () => { const code = new URLSearchParams(window.location.search).get('reservation') ?? ''; setTab('arrivals'); setSearch(code); setSelected(code); }; window.addEventListener('dgh:route-target', fn); return () => window.removeEventListener('dgh:route-target', fn); }, []);
  const [extension, setExtension] = useState<Row | null>(null);
  const [assignment, setAssignment] = useState<Row | null>(null);
  const { status: socketStatus } = useRealtime();
  const { panel: detailPanel, content: detailContent } = useFrontDeskHeight();
  const listScroll = useRef<HTMLDivElement>(null);
  const [noShow, setNoShow] = useState<Row | null>(null);
  const [clock, setClock] = useState(Date.now);
  const debouncedSearch = useDebouncedText(search);
  const d = usePagedData('/admin/front-desk', { tab, search: debouncedSearch }, { initialPageSize: 20, keepPreviousData: true, cachePaths: true });
  const lastCounts = useRef<Record<string, number>>({});
  useEffect(() => { if (d.data?.counts && !d.refreshing) lastCounts.current = d.data.counts; }, [d.data, d.refreshing]);
  const counts = d.refreshing && Object.keys(lastCounts.current).length ? lastCounts.current : d.data?.counts ?? lastCounts.current;
  const row = d.items.find(item => rcode(item) === selected) ?? d.items[0];
  const code = row ? rcode(row) : '';
  // Keep the actual selection when the list is reordered by a new arrival deadline.
  useEffect(() => { if (code && code !== selected) setSelected(code); }, [code, selected]);
  // Fetch details once, after the list refresh succeeds; do not fetch the old selection twice.
  const detail = useData<Row>(code ? `/admin/front-desk/reservations/${pathId(code)}` : null, { keepPreviousData: true, refreshKey: d.revision, live: false, cachePaths: true });
  useEffect(() => { listScroll.current?.scrollTo({ top: 0 }); }, [tab, debouncedSearch, d.pagination.page, d.pageSize]);
  const reload = d.reload;
  const o = useOps(reload);
  const peers = useBookingPresence(assignment ? rcode(assignment) : extension ? rcode(extension) : noShow ? rcode(noShow) : o.actionState?.bookingCode || code, assignment ? 'assign' : extension ? 'extend' : noShow ? 'no-show' : o.actionState?.presenceOperation ?? 'viewing');
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);
  // No periodic API polling. Revalidate at a displayed reservation's actual eligibility
  // boundary or at hotel midnight, when the date-based tabs can change.
  useEffect(() => {
    if (!d.data || d.refreshing || d.refreshFailed || d.loading || d.failed) return;
    const now = Date.now();
    const midnight = Date.parse(`${plusDays(today(), 1)}T00:00:00+07:00`);
    const deadlines = d.items.flatMap(item => {
      if (item.status === 'CHECKED_IN') {
        const cutoff = checkoutDeadline(item);
        return Number.isFinite(cutoff) && cutoff > now ? [cutoff] : [];
      }
      if (item.status !== 'CONFIRMED') return [];
      const state = obj(item.arrival), policy = obj(item.paymentPolicySnapshot);
      return [state.noShowEligibleAt, state.holdUntil, policy.checkInAt || `${date(item.checkIn)}T14:00:00+07:00`, policy.checkOutAt || `${date(item.checkOut)}T12:00:00+07:00`]
        .map(value => Date.parse(str(value))).filter(value => Number.isFinite(value) && value > now);
    });
    const globalBoundary = Date.parse(str(d.data.nextBoundaryAt));
    const next = Math.min(midnight, ...deadlines, ...(Number.isFinite(globalBoundary) && globalBoundary > now ? [globalBoundary] : []));
    let fired = false;
    const refreshBoundary = () => { if (fired) return; fired = true; setClock(Date.now()); reload(); };
    const timer = window.setTimeout(refreshBoundary, Math.max(250, next - now + 150));
    const visible = () => { if (!document.hidden && (d.data?.date !== today() || Date.now() >= next)) refreshBoundary(); };
    document.addEventListener('visibilitychange', visible);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [d.data, d.refreshing, d.refreshFailed, d.loading, d.failed, reload]);
  const busy = d.refreshing || detail.refreshing;
  const stale = d.refreshFailed || detail.refreshFailed;
  const tabs: { key: FrontDeskTab; label: Localized; icon: string; }[] = [
    { key: 'arrivals', label: L('Arrivals', 'Khách đến'), icon: 'arrivals' },
    { key: 'upcoming', label: L('Upcoming arrivals', 'Khách sắp đến'), icon: 'upcoming' },
    { key: 'inHouse', label: L('In-house', 'Đang lưu trú'), icon: 'in-house' },
    { key: 'departures', label: L('Departures', 'Khách đi'), icon: 'departures' },
  ];
  const switchTab = (next: FrontDeskTab) => { if (next === tab) return; setTab(next); setSelected(''); setSearch(''); };
  const act = (r: Row, operation: string) => {
    if (busy || stale) return;
    const base = `/admin/front-desk/reservations/${pathId(r.code)}`;
    if (operation === 'extend') { setExtension(r); return; }
    if (operation === 'assign') { setAssignment(r); return; }
    if (operation === 'check-in') { o.action(L('Check in guest', 'Nhận phòng cho khách'), `${base}/check-in`, 'POST', [], undefined, L('Verify the guest identity and room readiness before confirming.', 'Kiểm tra danh tính khách và tình trạng phòng trước khi xác nhận.')); return; }
    if (operation === 'check-out') { o.action(L('Check out guest', 'Trả phòng cho khách'), `${base}/check-out`, 'POST', [], undefined, L('Settle the folio and all service orders first.', 'Hoàn tất công nợ và tất cả yêu cầu dịch vụ trước.')); return; }
    if (operation === 'no-show') { setNoShow(r); return; }
    const limit = Date.parse(str(r.lateArrivalLimitAt));
    const latest = Number.isFinite(limit) ? hotelNow(new Date(limit - 60_000)) : undefined;
    const start = Date.parse(str(obj(r.paymentPolicySnapshot).checkInAt));
    const earliest = hotelNow(new Date(Math.max(Date.now() + 60_000, Number.isFinite(start) ? start : 0)));
    const arrivalChoices = [
      { value: 'CONTACT', label: L('Arrival time not confirmed', 'Chưa thống nhất giờ đến') },
      ...(!latest || earliest <= latest ? [{ value: 'AGREED', label: L('Agreed late arrival', 'Đã thống nhất giờ đến muộn') }] : []),
    ];
    o.open({
      title: L('Arrival update', 'Cập nhật giờ đến'), bookingCode: rcode(r), presenceOperation: 'arrival', fields: [
        field('arrivalMode', 'Arrival status', 'Tình trạng giờ đến', { kind: 'select', initial: 'CONTACT', choices: arrivalChoices }),
        field('expectedArrivalAt', 'Expected arrival (UTC+7)', 'Dự kiến đến (UTC+7)', { kind: 'datetime-local', minDate: earliest, maxDate: latest, visibleWhen: { key: 'arrivalMode', value: 'AGREED' } }),
        field('contactMethod', 'Contact method', 'Hình thức liên hệ', { kind: 'select', choices: [{ value: 'PHONE', label: L('Phone', 'Điện thoại') }, { value: 'EMAIL', label: L('Email', 'Email') }, { value: 'OTHER', label: L('Other', 'Khác') }], initial: 'PHONE' }), reason,
      ], detail: L('Record guest contact or agree an arrival time before the room hold expires. Recording contact does not extend the guaranteed room hold.', 'Ghi nhận liên hệ hoặc thống nhất giờ đến trước khi hết hạn giữ phòng. Ghi nhận liên hệ không kéo dài thời hạn giữ phòng.'), confirmLabel: L('Save arrival update', 'Lưu cập nhật giờ đến'), run: v => o.api(`${base}/late-arrival`, { method: 'POST', body: { contactMethod: v.contactMethod, reason: v.reason, ...(v.arrivalMode === 'AGREED' ? { expectedArrivalAt: new Date(`${v.expectedArrivalAt}+07:00`).toISOString() } : {}) } })
    });
  };
  return <Frame path="/front-desk" reload={reload} action={<span className={`fd-sync-indicator ${stale ? 'warning' : busy ? 'connecting' : socketStatus}`} role="status"><span className="fd-sync-dot" />{o.t(stale ? L('Refresh failed', 'Chưa thể đồng bộ') : busy ? L('Syncing', 'Đang đồng bộ') : socketStatus === 'live' ? L('Live', 'Đã kết nối') : L('Fallback sync', 'Đồng bộ dự phòng'))}</span>}>
    <div className="fd-master-metrics">
      {tabs.map(item => <button key={item.key} type="button" className="fd-master-metric" aria-pressed={tab === item.key} onClick={() => switchTab(item.key)}>
        <span><FrontDeskIcon name={item.icon} size={18} />{o.t(item.label)}</span>
        <strong>{counts[item.key] ?? (d.loading ? <Skeleton width="36px" /> : '—')}</strong>
        {item.key === 'arrivals' && <small className="fd-danger fd-noshow-count">{counts.awaitingNoShow ?? '—'} {o.t(L('awaiting no-show', 'chờ xác nhận không đến'))}</small>}
        {item.key === 'departures' && <small className={`fd-noshow-count ${Number(counts.overdueDepartures) > 0 ? 'fd-danger' : ''}`}><FrontDeskIcon name="overdue" size={14} />{counts.overdueDepartures ?? '—'} {o.t(L('overdue check-outs', 'quá hạn trả phòng'))}</small>}
      </button>)}
    </div>
    <Card className="fd-master-card">
      <div className="compact-tabs front-desk-tabs fd-master-tabs">{tabs.map(item => <button type="button" key={item.key} aria-pressed={tab === item.key} onClick={() => switchTab(item.key)}><FrontDeskIcon name={item.icon} size={16} />{o.t(item.label)}</button>)}</div>
      <div className="fd-master-layout">
        <section className="fd-master-list" aria-label={o.t(L('Guest list', 'Danh sách khách'))}>
          <h3>{o.t(L('Guest list', 'Danh sách khách'))}</h3>
          <SearchBox value={search} onChange={value => { setSearch(value); setSelected(''); }} placeholder={o.t(L('Search reference, guest or room', 'Tìm mã đặt, khách hoặc phòng'))} />
          <div ref={listScroll} className="fd-master-scroll" aria-busy={d.loading || d.refreshing}>
            {d.loading ? Array.from({ length: Math.min(5, d.pageSize) }, (_, i) => <div key={i} className="fd-guest-card"><Skeleton width="60%" /><Skeleton /><Skeleton width="70%" /></div>) : d.failed ? <Button variant="secondary" onClick={d.reload}>{o.t(L('Unable to load. Retry', 'Không tải được. Thử lại'))}</Button> : d.items.length ? d.items.map(item => <FrontDeskGuest key={rcode(item)} booking={item} active={code === rcode(item)} tab={tab} clock={clock} onSelect={() => setSelected(rcode(item))} />) : <p className="field-help">{o.t(L('No reservations found.', 'Không có đặt phòng.'))}</p>}
          </div>
          <LedgerPagination {...d.pagination} />
        </section>
        <section ref={detailPanel} className="fd-master-detail" aria-label={o.t(L('Selected reservation', 'Đặt phòng đang chọn'))} aria-busy={detail.loading || busy}>
          <div ref={detailContent} className="fd-detail-content">
            {!!peers.length && <div className="fd-presence" role="status"><div className="fd-presence-avatars" aria-hidden="true">{peers.slice(0, 4).map(peer => <span key={peer.userId}>{peer.name.trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase()}</span>)}</div><div><strong>{o.t(L('Staff also viewing this reservation', 'Nhân viên đang cùng xem đặt phòng'))}</strong><span>{peers.map(peer => `${peer.name} · ${o.t(({ viewing: L('Viewing', 'Đang xem'), 'check-in': L('Checking in', 'Đang nhận phòng'), 'check-out': L('Checking out', 'Đang trả phòng'), assign: L('Assigning room', 'Đang gán phòng'), arrival: L('Updating arrival', 'Đang cập nhật giờ đến'), extend: L('Extending stay', 'Đang gia hạn'), 'no-show': L('Marking no-show', 'Đang xác nhận không đến'), payment: L('Recording payment', 'Đang thu tiền'), refund: L('Reviewing refund', 'Đang xử lý hoàn tiền') } as Record<string, Localized>)[peer.operation] ?? L('Working on reservation', 'Đang thao tác'))}`).join(' · ')}</span></div></div>}

            {detail.loading || d.loading ? <div className="fd-detail-placeholder" aria-hidden="true"><Skeleton width="35%" /><Skeleton width="65%" /><div className="fd-info-grid">{Array.from({ length: 4 }, (_, i) => <div className="fd-placeholder-group" key={i}><Skeleton width="55%" /><Skeleton /><Skeleton width="75%" /><Skeleton /></div>)}</div></div> : detail.failed ? <Button variant="secondary" onClick={detail.reload}>{o.t(L('Unable to load details. Retry', 'Không tải được chi tiết. Thử lại'))}</Button> : detail.data && code && rcode(detail.data) === code ? <FrontDeskDetail key={code} booking={detail.data} tab={tab} clock={clock} actionsDisabled={busy || stale} onAction={operation => act(detail.data!, operation)} /> : <p className="field-help">{o.t(L('Select a reservation to view its details.', 'Chọn một đặt phòng để xem chi tiết.'))}</p>}
          </div>
        </section>
      </div>
    </Card>
    {assignment && <AssignRoomDialog booking={assignment} onClose={() => setAssignment(null)} onDone={() => { setAssignment(null); reload(); }} />}
    {noShow && <NoShowDialog booking={noShow} onClose={() => setNoShow(null)} onDone={() => { setNoShow(null); reload(); }} />}
    {extension && <ExtendStayDialog booking={extension} onClose={() => setExtension(null)} onDone={() => { setExtension(null); reload(); }} />}
    {o.dialog}
  </Frame>;
}
function Payments() {
  const { user } = useAdminAuth();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const online = usePagedData(canManage ? '/admin/payments/online-orders' : null);
  const refundRequests = usePagedData(canManage ? '/admin/payments/online-refunds' : null);
  const ledger = usePagedData('/admin/payments');
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('reservation') ?? '');
  useEffect(() => { const fn = () => setCode(new URLSearchParams(window.location.search).get('reservation') ?? ''); window.addEventListener('dgh:route-target', fn); return () => window.removeEventListener('dgh:route-target', fn); }, []);
  const [optionsRevision, setOptionsRevision] = useState(0);
  const folio = useData<Row>(code ? `/admin/payments/reservations/${pathId(code)}/folio` : null);
  const o = useOps(() => {
    ledger.reload();
    online.reload();
    refundRequests.reload();
    folio.reload();
    setOptionsRevision(value => value + 1);
  });
  const peers = useBookingPresence(o.actionState?.bookingCode || code, o.actionState?.presenceOperation ?? 'viewing');
  const b = folio.data;
  const availability = b ? folioAvailability(b, folio.refreshing, folio.refreshFailed) : null;
  const base = `/admin/payments/reservations/${pathId(code)}`;
  const serviceBase = '/admin/promotions';
  const payment = (refund: boolean) => o.action(refund ? L('Record refund', 'Ghi nhận hoàn tiền') : L('Record payment', 'Ghi nhận thu tiền'), `${base}/${refund ? 'manual-refund' : 'manual-payment'}`, 'POST', [
    { ...amountField, initial: !refund && num(b?.initialPaymentShortfallVnd) > 0 ? num(b?.initialPaymentShortfallVnd) : Math.abs(num(b?.balanceVnd)) },
    field('method', 'Method', 'Phương thức', { kind: 'select', choices: options(['CASH', 'BANK_TRANSFER']), initial: 'CASH' }),
    field('reference', 'Bank reference (required for transfer)', 'Mã giao dịch (bắt buộc khi chuyển khoản)', { required: false, maxLength: 120 }),
    field('note', 'Note', 'Ghi chú', { required: false, maxLength: 300 }),
    field('completed', refund ? 'Actual refund completed' : 'Actual payment received', refund ? 'Đã thực hiện hoàn tiền' : 'Đã thực nhận tiền', { kind: 'check' })
  ], (v, id) => ({
    amountVnd: Number(v.amountVnd),
    method: v.method,
    idempotencyKey: id,
    ...(v.reference ? { reference: v.reference } : {}),
    ...(v.note ? { note: v.note } : {}),
    ...(refund ? { externallyCompleted: true } : {})
  }), L('Records a real external cash/bank transaction; does not transfer money.', 'Chỉ ghi nhận giao dịch tiền mặt/chuyển khoản thực tế, không chuyển tiền.'));
  return <Frame path="/payments" reload={() => {
    ledger.reload();
    online.reload();
    refundRequests.reload();
    folio.reload();
    setOptionsRevision(value => value + 1);
  }}>
    {!!peers.length && <div className="fd-presence"><Icon name="users" />{o.t(L('Staff also viewing / editing', 'Nhân viên đang cùng xem / thao tác'))}: {peers.map(peer => peer.name).join(', ')}</div>}
    <Card className="reservation-folio" title={o.t(L('Reservation folio', 'Công nợ đặt phòng'))}>
      <RemoteSelect source="reservations" refreshKey={optionsRevision} label={o.t(L('Reservation', 'Đặt phòng'))} value={code} onChange={e => setCode(e.target.value)} />
      {code && <DataState {...folio} shape="folio">
        {b && availability && <div className="folio-editorial">
          <div className="folio-booking-context">
            <Icon name="clipboard" size={18} />
            <strong>{str(b.code) || code}</strong>
            <Badge tone={b.bookingStatus === 'CHECKED_IN' ? 'success' : 'neutral'}><StatusValue value={b.bookingStatus} /></Badge>
          </div>
          <div className="metric-grid three folio-metrics">
            <Metric className="folio-metric" icon="receipt" label={o.t(L('Due', 'Phải thu'))} value={<Cash value={b.dueVnd} />} delta={o.t(L('Total payment obligation', 'Nghĩa vụ thanh toán'))} />
            <Metric className="folio-metric" icon="check" label={o.t(L('Net received', 'Đã thu ròng'))} value={<Cash value={b.netReceived} />} delta={o.t(L('Payments less refunds', 'Đã thu trừ hoàn tiền'))} />
            <Metric className={`folio-metric folio-balance ${availability.balance < 0 ? 'is-refund' : availability.balance === 0 ? 'is-settled' : 'is-due'}`} icon="wallet" label={o.t(availability.balance < 0 ? L('To refund', 'Cần hoàn') : availability.balance === 0 ? L('Zero balance', 'Số dư bằng 0') : L('Balance', 'Còn phải thu'))} value={<Cash value={Math.abs(availability.balance)} />} delta={o.t(availability.balance === 0 ? L('No outstanding balance', 'Không còn công nợ') : availability.balance < 0 ? L('Credit balance · review refund eligibility', 'Số dư thừa · kiểm tra điều kiện hoàn') : L('Outstanding balance', 'Số dư hiện tại'))} />
          </div>
          {folio.refreshFailed && <div className="folio-refresh-warning" role="alert"><Icon name="info" size={16} /><span>{o.t(L('Unable to refresh. Review the latest folio before recording a transaction.', 'Không thể đồng bộ. Kiểm tra công nợ mới nhất trước khi ghi giao dịch.'))}</span><Button variant="secondary" onClick={folio.reload}>{o.t(L('Retry', 'Thử lại'))}</Button></div>}
          <FolioSection title={L('Folio actions', 'Thao tác công nợ')} icon="wallet">
            <div className="folio-actions">
              <FolioAction tone="pay" icon="wallet" reason={availability.payment} label={L('Record payment', 'Ghi nhận thu tiền')} onClick={() => payment(false)} />
              {o.manager && num(b.balanceVnd) < 0 && !b.paymentOrder && <FolioAction tone="refund" icon="refund" reason={availability.refund} label={L('Record refund', 'Ghi nhận hoàn tiền')} onClick={() => payment(true)} />}
              {o.manager && num(b.balanceVnd) < 0 && obj(b.paymentOrder).provider === 'VNPAY' && <FolioAction tone="refund" icon="refund" reason={availability.refund} label={L('Approve VNPAY refund', 'Duyệt hoàn tiền VNPAY')} onClick={() => o.action(L('Approve sandbox refund', 'Duyệt hoàn tiền Sandbox'), `${base}/vnpay-refund`, 'POST', [{ ...amountField, initial: Math.abs(num(b.balanceVnd)) }], (v, id) => ({ amountVnd: Number(v.amountVnd), idempotencyKey: id }), L('Unknown results must be reconciled before retrying.', 'Kết quả chưa rõ cần đối soát trước khi thử lại.'))} />}
              {o.manager && num(b.balanceVnd) < 0 && obj(b.paymentOrder).provider === 'MOCK' && <FolioAction tone="refund" icon="refund" reason={availability.refund} label={L('Approve mock refund', 'Duyệt hoàn tiền giả lập')} onClick={() => o.action(L('Approve test refund', 'Duyệt hoàn tiền thử nghiệm'), `${base}/mock-refund`, 'POST', [{ ...amountField, initial: Math.abs(num(b.balanceVnd)) }], (v, id) => ({ amountVnd: Number(v.amountVnd), idempotencyKey: id }), L('Development only. No real money is transferred.', 'Chỉ kiểm thử. Không chuyển tiền thật.'))} />}
              {o.manager && <FolioAction tone="adjust" icon="sliders" reason={availability.mutation} label={L('Adjust folio', 'Điều chỉnh công nợ')} onClick={() => o.action(L('Adjust folio', 'Điều chỉnh công nợ'), `${base}/adjustments`, 'POST', [{ ...amountField, min: -2000000000 }, reason], (v, id) => ({ amountVnd: Number(v.amountVnd), reason: v.reason, idempotencyKey: id }))} />}
              <FolioAction tone="service" icon="package-plus" reason={availability.mutation} label={L('Add extra service', 'Thêm dịch vụ')} onClick={() => o.action(L('Order extra service', 'Đặt dịch vụ'), `${serviceBase}/reservations/${pathId(code)}/services`, 'POST', [field('serviceCode', 'Service', 'Dịch vụ', { kind: 'select', optionSource: 'services' }), field('quantity', 'Quantity', 'Số lượng', { kind: 'number', min: 1, max: 30, initial: 1 })], (v, id) => ({ serviceCode: v.serviceCode, quantity: Number(v.quantity), clientRequestId: id }))} />
            </div>
          </FolioSection>
          <FolioSection title={L('Extra services', 'Dịch vụ phát sinh')} icon="sparkles" count={rows(b.services).length}>
            <Table resetKey={code} data={rows(b.services)} columns={[
              col('service', 'Service', 'Dịch vụ', r => str(obj(r.service).name)),
              col('quantity', 'Quantity', 'Số lượng'),
              cashCol('totalVnd', 'Total', 'Tổng'),
              statusCol('status', 'Status', 'Trạng thái'),
              col('actions', 'Actions', 'Thao tác', r => r.status === 'REQUESTED' && <div className="folio-service-actions">
                {['fulfill', 'cancel'].map(kind => <FolioAction key={kind} compact tone={kind === 'fulfill' ? 'pay' : 'refund'} icon={kind === 'fulfill' ? 'check' : 'close'} reason={availability.mutation} label={kind === 'fulfill' ? L('Fulfill', 'Đã cung cấp') : L('Cancel', 'Hủy')} onClick={() => o.action(kind === 'fulfill' ? L('Fulfill service', 'Cung cấp dịch vụ') : L('Cancel service', 'Hủy dịch vụ'), `${serviceBase}/orders/${pathId(r.id)}/${kind}`, 'POST')} />)}
              </div>)
            ]} />
          </FolioSection>
          <FolioSection title={L('Folio adjustment history', 'Lịch sử điều chỉnh công nợ')} icon="sliders" count={rows(b.adjustments).length}>
            <Table resetKey={code} data={rows(b.adjustments)} columns={[cashCol('amountVnd', 'Adjustment', 'Điều chỉnh'), col('reason', 'Reason', 'Lý do'), dateCol('createdAt', 'Date', 'Ngày')]} />
          </FolioSection>
        </div>}
      </DataState>}
    </Card>
    {canManage && <DataState {...online}><Card title={o.t(L('Online payment orders', 'Lệnh thanh toán trực tuyến'))}><Table pinnedFirst data={online.items} pagination={online.pagination} columns={[col('booking', 'Reservation', 'Đặt phòng', r => str(obj(r.booking).code)), col('provider', 'Provider', 'Nhà cung cấp'), col('environment', 'Environment', 'Môi trường'), col('channel', 'Channel', 'Kênh'), cashCol('amountVnd', 'Amount', 'Số tiền'), statusCol('status', 'Status', 'Trạng thái'), col('transactionRef', 'Transaction', 'Mã giao dịch'), dateTimeCol('expiresAt', 'Expiry', 'Hết hạn'), col('action', 'Actions', 'Thao tác', r => r.provider === 'VNPAY' && <Act label={L('Reconcile', 'Đối soát')} onClick={() => o.action(L('Query VNPAY payment', 'Truy vấn thanh toán VNPAY'), `/admin/payments/online-orders/${pathId(r.id)}/reconcile`, 'POST', [], undefined, L('Query the provider; confirm only a verified successful transaction.', 'Truy vấn nhà cung cấp; chỉ xác nhận giao dịch thành công đã xác minh.'))} />)]} /></Card></DataState>}
    {canManage && <DataState {...refundRequests}><Card title={o.t(L('Online refund requests', 'Yêu cầu hoàn tiền trực tuyến'))}><Table pinnedFirst data={refundRequests.items} pagination={refundRequests.pagination} columns={[col('booking', 'Reservation', 'Đặt phòng', r => str(obj(obj(r.paymentOrder).booking).code)), cashCol('amountVnd', 'Amount', 'Số tiền'), statusCol('status', 'Status', 'Trạng thái'), col('providerRef', 'Reference', 'Mã giao dịch'), dateTimeCol('createdAt', 'Date', 'Ngày')]} /></Card></DataState>}
    <DataState {...ledger}>
      <Card title={o.t(L('Transaction ledger', 'Sổ giao dịch'))}>
        <Table pinnedFirst data={ledger.items} pagination={ledger.pagination} columns={[
          col('booking', 'Reservation', 'Đặt phòng', r => str(obj(r.booking).code)),
          statusCol('kind', 'Kind', 'Loại'),
          statusCol('method', 'Method', 'Phương thức'),
          cashCol('amountVnd', 'Amount', 'Số tiền'),
          col('reference', 'Reference', 'Mã giao dịch'),
          dateCol('createdAt', 'Date', 'Ngày')
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
const housekeepingIcon = (status: string) => status === 'CLEAN' ? 'sparkles' : status === 'INSPECTED' ? 'shield' : 'info';
function Housekeeping() {
  const d = useData<Row[]>('/admin/housekeeping');
  const o = useOps(d.reload);
  return <Frame path="/housekeeping" reload={d.reload}>
    <DataState {...d}>
      <div className="metric-grid three">
        {['DIRTY', 'CLEAN', 'INSPECTED'].map(s => <Metric key={s} className={`hk-metric hk-metric-${s.toLowerCase()}`} label={o.t(L(s === 'DIRTY' ? 'Dirty' : s === 'CLEAN' ? 'Clean' : 'Inspected', s === 'DIRTY' ? 'Cần dọn' : s === 'CLEAN' ? 'Đã dọn' : 'Đã kiểm tra'))} value={rows(d.data).filter(r => r.cleaningStatus === s).length} icon={housekeepingIcon(s)} />)}
      </div>
      <Card>
        <Table pinnedFirst data={rows(d.data)} columns={[
          col('number', 'Room', 'Phòng'),
          col('floor', 'Floor', 'Tầng'),
          statusCol('cleaningStatus', 'Status', 'Trạng thái'),
          col('actions', 'Actions', 'Thao tác', r => <RowActions>
            {(r.cleaningStatus === 'DIRTY' ? ['CLEAN'] : r.cleaningStatus === 'CLEAN' ? ['DIRTY', 'INSPECTED'] : ['DIRTY']).map(s => <Button key={s} type="button" variant="secondary" className={`hk-action hk-action-${s.toLowerCase()}`} icon={housekeepingIcon(s)} onClick={() => o.action(L('Update housekeeping', 'Cập nhật buồng phòng'), `/admin/housekeeping/rooms/${pathId(r.number)}`, 'PATCH', [], () => ({ status: s }), L(`Mark room ${str(r.number)} as ${s.toLowerCase()}?`, `Xác nhận phòng ${str(r.number)} ${s === 'CLEAN' ? 'đã dọn' : s === 'INSPECTED' ? 'đã kiểm tra' : 'cần dọn'}?`))}>{o.t(s === 'CLEAN' ? L('Mark clean', 'Đã dọn') : s === 'INSPECTED' ? L('Inspect', 'Đã kiểm tra') : L('Mark dirty', 'Cần dọn'))}</Button>)}
          </RowActions>)
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
function Guests() {
  const [query, setQuery] = useState('');
  const debouncedSearch = useDebouncedText(query);
  const d = usePagedData('/admin/guests', { search: debouncedSearch });
  const reviews = usePagedData('/admin/guests/reviews');
  const o = useOps(() => {
    d.reload();
    reviews.reload();
  });
  return <Frame path="/guests" reload={() => {
    d.reload();
    reviews.reload();
  }}>
    <Card title={o.t(L('Guest directory', 'Danh sách khách'))}>
      <SearchBox value={query} onChange={setQuery} placeholder={o.t(L('Find guest', 'Tìm khách'))} />
      <DataState {...d}><Table pinnedFirst data={d.items} pagination={d.pagination} columns={[
        col('name', 'Name', 'Họ tên'),
        col('email', 'Email', 'Email'),
        col('phone', 'Phone', 'Điện thoại'),
        col('stays', 'Completed stays', 'Lượt lưu trú hoàn tất'),
        col('bookings', 'Reservations', 'Đặt phòng', r => rows(r.bookings).map(b => str(b.code)).join(', '))
      ]} /></DataState>
    </Card>
    <DataState {...reviews}>
      <Card title={o.t(L('Verified stay reviews', 'Đánh giá lưu trú xác thực'))}>
        <Table pinnedFirst data={reviews.items} pagination={reviews.pagination} columns={[
          col('guest', 'Guest', 'Khách', r => str(obj(obj(r.booking).guest).name)),
          col('stars', 'Stars', 'Sao'),
          col('comment', 'Review', 'Đánh giá'),
          col('response', 'Response', 'Phản hồi'),
          col('isVisible', 'Visible', 'Hiển thị', r => o.t(r.isVisible ? L('Yes', 'Có') : L('No', 'Không'))),
          ...(o.manager ? [col('actions', 'Actions', 'Thao tác', r => <Act label={L('Moderate', 'Duyệt / phản hồi')} onClick={() => o.action(L('Moderate review', 'Duyệt đánh giá'), `/admin/guests/reviews/${pathId(r.id)}`, 'PATCH', [field('response', 'Response', 'Phản hồi', { kind: 'textarea', initial: str(r.response), maxLength: 2000, required: false }), field('isVisible', 'Publish review', 'Công khai đánh giá', { kind: 'check', required: false, initial: Boolean(r.isVisible) })], v => ({ response: v.response, isVisible: v.isVisible }))} />)] : [])
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
function Promotions() {
  const d = useData<Row>('/admin/promotions');
  const o = useOps(d.reload);
  const promotionFields = (r?: Row): Field[] => [
    ...(!r ? [field('code', 'Promotion code', 'Mã ưu đãi', { kind: 'promotion-code', required: false, maxLength: 32 })] : []),
    field('discountPercent', 'Discount (%)', 'Giảm (%)', { kind: 'number', min: 1, max: 30, initial: r ? num(r.discountPercent) : undefined }),
    field('startsAt', 'Start (UTC+7)', 'Bắt đầu (UTC+7)', { kind: 'datetime-local', initial: r ? hotelNow(new Date(str(r.startsAt))) : undefined }),
    field('endsAt', 'End (UTC+7)', 'Kết thúc (UTC+7)', { kind: 'datetime-local', initial: r ? hotelNow(new Date(str(r.endsAt))) : undefined }),
    field('usageLimit', 'Usage limit', 'Giới hạn lượt dùng', { kind: 'number', min: Math.max(1, num(r?.usageCount)), max: 2000000000, initial: r ? num(r.usageLimit) : undefined }),
    field('isActive', 'Active', 'Hoạt động', { kind: 'check', required: false, initial: r ? Boolean(r.isActive) : true }),
  ];
  const serviceFields = (r?: Row): Field[] => [
    field('name', 'Service name (EN)', 'Tên dịch vụ (EN)', { maxLength: 120, initial: str(r?.name) }),
    field('nameVi', 'Service name (VI)', 'Tên dịch vụ (VI)', { maxLength: 120, initial: str(r?.nameVi), required: false }),
    field('unit', 'Unit (EN)', 'Đơn vị (EN)', { maxLength: 40, initial: str(r?.unit) }),
    field('unitVi', 'Unit (VI)', 'Đơn vị (VI)', { maxLength: 40, initial: str(r?.unitVi), required: false }),
    { ...amountField, key: 'priceVnd', min: 0, initial: r ? num(r.priceVnd) : undefined },
    field('eyebrowEn', 'Subtitle (EN)', 'Tiêu đề phụ (EN)', { maxLength: 120, initial: str(r?.eyebrowEn), required: false }),
    field('eyebrowVi', 'Subtitle (VI)', 'Tiêu đề phụ (VI)', { maxLength: 120, initial: str(r?.eyebrowVi), required: false }),
    field('descriptionEn', 'Description (EN)', 'Mô tả (EN)', { kind: 'textarea', maxLength: 2000, initial: str(r?.descriptionEn), required: false }),
    field('descriptionVi', 'Description (VI)', 'Mô tả (VI)', { kind: 'textarea', maxLength: 2000, initial: str(r?.descriptionVi), required: false }),
    field('imageUrl', 'Service cover image', 'Ảnh đại diện dịch vụ', { kind: 'service-image', initial: str(r?.imageUrl), required: false }),
    field('isActive', 'Active', 'Hoạt động', { kind: 'check', required: false, initial: r ? Boolean(r.isActive) : true }),
  ];
  const promotionPath = (r: Row) => `/admin/promotions/${pathId(r.code)}`;
  const servicePath = (r: Row) => `/admin/promotions/services/${pathId(r.code)}`;
  const serviceName = (r: Row) => (o.vi ? str(r.nameVi) : '') || str(r.name);
  const serviceUnit = (r: Row) => (o.vi ? str(r.unitVi) : '') || str(r.unit);
  const saveService = (r?: Row) => {
    const fields = serviceFields(r);
    o.action(r ? L('Edit extra service', 'Chỉnh sửa dịch vụ') : L('Create extra service', 'Tạo dịch vụ'), r ? servicePath(r) : '/admin/promotions/services', r ? 'PATCH' : 'POST', fields, v => ({
      ...own(v, fields),
      // Empty optional fields must be sent as null to clear saved values.
      ...Object.fromEntries(['nameVi', 'unitVi', 'eyebrowEn', 'eyebrowVi', 'descriptionEn', 'descriptionVi', 'imageUrl'].map(key => [key, str(v[key]).trim() || null])),
    }));
  };
  const remove = (r: Row, service: boolean) => {
    const name = str(r.name) || rcode(r);
    const target = service ? L(name, str(r.nameVi) || name) : rcode(r);
    o.open(createDeleteAction({
      title: service ? L('Delete extra service', 'Xóa dịch vụ bổ sung') : L('Delete promotion', 'Xóa ưu đãi'),
      target,
      run: () => o.api(service ? servicePath(r) : promotionPath(r), { method: 'DELETE' }),
    }));
  };
  const active = (r: Row) => o.t(r.isActive ? L('Yes', 'Có') : L('No', 'Không'));
  return <Frame path="/promotions" reload={d.reload}>
    <DataState {...d}>
      <Card title={o.t(L('Promotion codes', 'Mã ưu đãi'))} action={o.manager && <Button icon="plus" onClick={() => o.action(L('Create promotion', 'Tạo ưu đãi'), '/admin/promotions', 'POST', promotionFields())}>{o.t(L('Add promotion', 'Thêm ưu đãi'))}</Button>}>
        <Table data={rows(d.data?.promotions)} columns={[
          col('code', 'Code', 'Mã'),
          col('discountPercent', 'Discount (%)', 'Giảm (%)'),
          dateTimeCol('startsAt', 'Start', 'Bắt đầu'),
          dateTimeCol('endsAt', 'End', 'Kết thúc'),
          col('usageCount', 'Used', 'Đã dùng'),
          col('usageLimit', 'Limit', 'Giới hạn'),
          col('isActive', 'Active', 'Hoạt động', active),
          ...(o.manager ? [col('actions', 'Actions', 'Thao tác', r => <RowActions>
            <IconAction name="edit" label={o.t(L('Edit', 'Sửa'))} onClick={() => o.action(L('Edit promotion', 'Chỉnh sửa ưu đãi'), promotionPath(r), 'PATCH', promotionFields(r), undefined, L(`Promotion code: ${rcode(r)} (cannot be changed).`, `Mã ưu đãi: ${rcode(r)} (không thể thay đổi).`))} />
            <IconAction name="trash" danger label={o.t(L('Delete', 'Xóa'))} onClick={() => remove(r, false)} />
          </RowActions>)] : []),
        ]} />
      </Card>
      <Card title={o.t(L('Extra services', 'Dịch vụ bổ sung'))} action={o.manager && <Button icon="plus" onClick={() => saveService()}>{o.t(L('Add service', 'Thêm dịch vụ'))}</Button>}>
        <Table data={rows(d.data?.extraServices)} columns={[
          col('code', 'Code', 'Mã'),
          col('name', 'Name', 'Tên', serviceName),
          col('unit', 'Unit', 'Đơn vị', serviceUnit),
          cashCol('priceVnd', 'Price', 'Giá'),
          col('isActive', 'Active', 'Hoạt động', active),
          ...(o.manager ? [col('actions', 'Actions', 'Thao tác', r => <RowActions>
            <IconAction name="edit" label={o.t(L('Edit', 'Sửa'))} onClick={() => saveService(r)} />
            <IconAction name="trash" danger label={o.t(L('Delete', 'Xóa'))} onClick={() => remove(r, true)} />
          </RowActions>)] : []),
        ]} />
      </Card>
    </DataState>
    {o.dialog}
  </Frame>;
}
function Reports() {
  const { t } = useLocale();
  const [range, setRange] = useState({ from: today().slice(0, 7) + '-01', to: plusDays(today(), 1) });
  const [filter, setFilter] = useState(range);
  const d = useData<Row>(`/admin/reports?from=${filter.from}&to=${filter.to}`);
  const data = d.data;
  const metrics: [
    string,
    Localized,
    boolean
  ][] = [
      ['availableRoomNights', L('Available room-nights', 'Đêm phòng có thể bán'), false],
      ['soldNights', L('Booked room-nights', 'Đêm phòng đã đặt'), false],
      ['roomRevenueVnd', L('Booked room revenue', 'Doanh thu phòng đã đặt'), true],
      ['cashCollectedVnd', L('Net payments', 'Tiền thu ròng'), true],
      ['noShowChargesVnd', L('No-show assessed charges', 'Khoản phải thu do không đến'), true],
      ['occupancyPercent', L('Booked occupancy (%)', 'Công suất đặt (%)'), false],
      ['adrVnd', L('ADR', 'ADR'), true],
      ['revparVnd', L('RevPAR', 'RevPAR'), true]
    ];
  return <Frame path="/reports" reload={d.reload}>
    <Card>
      <form className="table-toolbar" onSubmit={e => {
        e.preventDefault();
        if (range.from && range.to > range.from)
          setFilter({ ...range });
      }}>
        <TextInput type="date" label={t(L('From', 'Từ ngày'))} value={range.from} onChange={e => setRange(v => ({ ...v, from: e.target.value }))} />
        <TextInput type="date" label={t(L('To (exclusive)', 'Đến (không bao gồm)'))} value={range.to} min={nextPickerValue(range.from, false)} onChange={e => setRange(v => ({ ...v, to: e.target.value }))} />
        <Button type="submit">
          {t(L('Apply period', 'Áp dụng kỳ'))}
        </Button>
      </form>
    </Card>
    <DataState {...d}>
      <div className="metric-grid three">
        {metrics.map(([key, label, money]) => <Metric key={key} label={t(label)} value={data ? (money ? <Cash value={data[key]} /> : str(data[key])) : '—'} icon="chart" />)}
      </div>
      <Card>
        <p>
          {t(L('Booked room revenue is not recognized accounting revenue. Net payments are actual recorded receipts less refunds by transaction date. No-show assessed charges are reported by confirmation date, not additional cash receipts. Occupancy uses current sellable inventory and recorded maintenance blocks.', 'Doanh thu phòng đã đặt không phải doanh thu kế toán đã ghi nhận. Tiền thu ròng là số thu thực tế trừ hoàn tiền theo ngày giao dịch. Khoản phải thu do không đến tính theo ngày xác nhận, không cộng thêm vào tiền thu ròng. Công suất dựa trên tồn phòng mở bán hiện tại và lịch bảo trì.'))}
        </p>
      </Card>
    </DataState>
  </Frame>;
}
export function BusinessPage({ path }: {
  path: string;
}) {
  switch (path) {
    case '/hotel': return <Hotel />;
    case '/room-types': return <RoomTypes />;
    case '/physical-rooms': return <Physical />;
    case '/inventory': return <Inventory />;
    case '/pricing': return <Pricing />;
    case '/reservations': return <Reservations />;
    case '/front-desk': return <FrontDesk />;
    case '/payments': return <Payments />;
    case '/housekeeping': return <Housekeeping />;
    case '/guests': return <Guests />;
    case '/promotions': return <Promotions />;
    case '/reports': return <Reports />;
    default: return null;
  }
}

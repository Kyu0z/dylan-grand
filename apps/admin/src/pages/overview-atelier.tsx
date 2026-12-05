import { useEffect, useState, type ReactNode } from 'react';
import { Button, Icon, PageHeader } from '../components/ui';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { canAccess, useAdminAuth } from '../lib/admin-auth';
import { formatMoney, L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { useData } from './business-ui';
import { FrontDeskIcon } from './front-desk-visuals';
import './overview-atelier.css';

type Cleaning = 'DIRTY' | 'CLEAN' | 'INSPECTED';
type Room = { number: string; floor: number; cleaningStatus: Cleaning; };
type DayFlow = { date: string; collected: number; refunded: number; methods: Record<string, number>; };
type OverviewData = {
  date: string; generatedAt: string; nextBoundaryAt: string; dirtyRooms: number;
  housekeeping: { dirty: number; clean: number; inspected: number; rooms: Room[]; };
  sellableRooms?: number; arrivals?: number; departures?: number;
  attention?: { noShow: number; overdue: number; pending: number; paymentReview: number; };
  inventory?: { occupied: number; reserved: number; blocked: number; vacant: number; occupiedSellable: number; sellable: number; };
  agenda?: { code: string; room: string; kind: 'arrival' | 'departure'; at: string; }[];
  forecast?: { date: string; arrivals: number; departures: number; }[];
  finance?: { daily: DayFlow[]; inHouseBalance: number; otherBalance: number; refundReview: number; };
};
type Navigate = (url: string) => void;
const statuses = ['DIRTY', 'CLEAN', 'INSPECTED'] as const;
const cleaningInfo = { DIRTY: { label: L('Dirty', 'Cần dọn'), icon: 'info', tone: 'red' }, CLEAN: { label: L('Clean', 'Đã dọn'), icon: 'sparkles', tone: 'blue' }, INSPECTED: { label: L('Inspected', 'Đã kiểm tra'), icon: 'shield', tone: 'green' } };
const hkPath = (status = '', room = '') => `/housekeeping?${new URLSearchParams({ status, room })}`;
const deskPath = (tab: string, focus = '', reservation = '') => `/front-desk?${new URLSearchParams({ tab, focus, reservation })}`;
const dateLabel = (s: string) => s.slice(5).split('-').reverse().join('/');
const nextDay = (s: string) => new Date(Date.parse(`${s}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const dayColor = ['#719b82', '#bca075', '#7299b4', '#b76f65'];

function Panel({ title, sub, onOpen, children, className = '' }: { title: string; sub?: string; onOpen?: () => void; children: ReactNode; className?: string; }) {
  const { t } = useLocale();
  return <section className={`ov-panel ${className}`}>
    <header className="ov-panel-head">
      <div>
        <h2>
          {title}
        </h2>
        {sub && <p>
          {sub}
        </p>}
      </div>
      {onOpen && <button type="button" className="ov-link" onClick={onOpen}>
        {t(L('Open module', 'Mở module'))}
        <Icon name="arrow" size={15} />
      </button>}
    </header>
    {children}
  </section>;
}
function Tile({ title, value, hint, icon, tone = 'gold', open }: { title: string; value: number; hint: string; icon: string; tone?: string; open: () => void; }) {
  return <button type="button" className={`ov-tile ov-${tone}`} onClick={open}>
    <span className="ov-tile-top">
      <span>
        {title}
      </span>
      <span className="ov-icon">
        {icon === 'arrivals' || icon === 'departures' ? <FrontDeskIcon name={icon} size={20} /> : <Icon name={icon} size={20} />}
      </span>
    </span>
    <strong>
      {value}
    </strong>
    <span className="ov-tile-foot">
      {hint}
      <Icon name="arrow" size={17} />
    </span>
  </button>;
}
function Task({ title, hint, count, icon, tone, open }: { title: string; hint: string; count: number; icon: string; tone: string; open: () => void; }) {
  return <button type="button" className={`ov-task ov-${tone}`} onClick={open}>
    <span className="ov-icon">
      <Icon name={icon} />
    </span>
    <span className="ov-task-copy">
      <strong>
        {title}
      </strong>
      <small>
        {hint}
      </small>
    </span>
    <b>
      {count}
    </b>
    <Icon name="arrow" size={16} />
  </button>;
}
function Housekeeping({ data, go }: { data: OverviewData['housekeeping']; go: Navigate; }) {
  const { t } = useLocale();
  const [filter, setFilter] = useState<Cleaning | ''>('');
  const counts = { DIRTY: data.dirty, CLEAN: data.clean, INSPECTED: data.inspected };
  const floors = Array.from(new Set(data.rooms.map(r => r.floor))).sort((a, b) => a - b);
  return <Panel title={t(L('Housekeeping · Room readiness', 'Buồng phòng · Tình trạng vệ sinh'))} sub={t(L(`${data.rooms.length} rooms · cleanliness is independent of inventory`, `${data.rooms.length} phòng · vệ sinh độc lập với tồn phòng`))} onOpen={() => go('/housekeeping')} className="ov-housekeeping">

    <div className="ov-hk-stats">
      {statuses.map(s => <button type="button" key={s} className={`ov-hk-stat ov-${cleaningInfo[s].tone}`} aria-pressed={filter === s} onClick={() => setFilter(filter === s ? '' : s)}>
        <span>
          <Icon name={cleaningInfo[s].icon} size={17} />
          {t(cleaningInfo[s].label)}
        </span>
        <strong>
          {counts[s]}
        </strong>
      </button>)}
    </div>

    <div className="ov-filter" aria-label={t(L('Room filter', 'Lọc phòng'))}>
      <button type="button" aria-pressed={!filter} onClick={() => setFilter('')}>
        {t(L('All rooms', 'Tất cả phòng'))}
      </button>
      {statuses.map(s => <button type="button" key={s} aria-pressed={filter === s} onClick={() => setFilter(s)}>
        {t(cleaningInfo[s].label)}
      </button>)}
    </div>

    <div className="ov-floors">
      {floors.map(floor => {
        const all = data.rooms.filter(r => r.floor === floor); const visible = all.filter(r => !filter || r.cleaningStatus === filter); return visible.length > 0 && <div key={floor} className="ov-floor">
          <div className="ov-floor-label">
            <strong>
              {t(L(`Floor ${floor}`, `Tầng ${floor}`))}
            </strong>
            <small>{visible.length}/{all.length} {t(L('rooms', 'phòng'))}</small>
          </div>
          <div className="ov-room-grid">
            {visible.map(r => <button type="button" key={r.number} className={`ov-room ov-${cleaningInfo[r.cleaningStatus].tone}`} onClick={() => go(hkPath('', r.number))}>
              <span>
                <strong>
                  {r.number}
                </strong>
                <Icon name={cleaningInfo[r.cleaningStatus].icon} size={15} />
              </span>
              <small>
                {t(cleaningInfo[r.cleaningStatus].label)}
              </small>
            </button>)}
          </div>
        </div>;
      })}
      {!data.rooms.some(r => !filter || r.cleaningStatus === filter) && <p className="ov-empty">
        {t(L('No rooms in this state.', 'Không có phòng ở trạng thái này.'))}
      </p>}
    </div>

    <div className="ov-panel-foot">
      {t(L('Click a room to open its housekeeping record.', 'Chọn phòng để mở thông tin buồng phòng tương ứng.'))}
    </div>

  </Panel>;
}
function Donut({ values, colors, main, label }: { values: number[]; colors: string[]; main: string | number; label: string; }) {
  const total = values.reduce((a, b) => a + b, 0);
  let offset = 0;
  const segments = values.flatMap((n, i) => { if (!n || !total) return []; const start = offset; offset += n / total * 100; return [`${colors[i]} ${start}% ${offset}%`]; });
  return <div className="ov-donut" role="img" aria-label={`${label}: ${String(main)}`} style={{ background: total ? `conic-gradient(${segments.join(',')})` : 'var(--line)' }}>
    <div>
      <strong>
        {main}
      </strong>
      <small>
        {label}
      </small>
    </div>
  </div>;
}
function Inventory({ data, go, date }: { data: NonNullable<OverviewData['inventory']>; go: Navigate; date: string; }) {
  const { t } = useLocale();
  const occupancy = data.sellable ? Math.round(data.occupiedSellable / data.sellable * 100) : null;
  const entries = [{ title: L('Occupied', 'Có khách'), value: data.occupied, color: '#78a98e' }, { title: L('Reserved', 'Đã giữ'), value: data.reserved, color: '#c0a373' }, { title: L('Closed / maintenance', 'Ngừng bán / bảo trì'), value: data.blocked, color: '#7299b4' }, { title: L('Vacant', 'Còn trống'), value: data.vacant, color: 'var(--ov-vacant)' }];
  const open = () => go(`/inventory?from=${date}`);
  return <Panel title={t(L('Room inventory', 'Tình trạng tồn phòng'))} sub={t(L('Current room occupancy and holds for today', 'Tình trạng sử dụng phòng và giữ phòng hôm nay'))} onOpen={open} className="ov-inventory">
    <div className="ov-donut-row">
      <Donut values={entries.map(x => x.value)} colors={entries.map(x => x.color)} main={occupancy === null ? '—' : `${occupancy}%`} label={t(L('Sellable occupancy', 'Lấp đầy phòng mở bán'))} />
      <div className="ov-legend-list">
        {entries.map(e => <button key={e.title.en} type="button" onClick={open}>
          <i style={{ background: e.color }} />
          <span>
            {t(e.title)}
          </span>
          <strong>
            {e.value}
          </strong>
        </button>)}
      </div>
    </div>
    <div className="ov-panel-foot ov-occupancy-foot">
      <Icon name="bed" size={24} />
      <div>
        <strong>{data.occupiedSellable} / {data.sellable}</strong>
        <small>
          {t(L('Sellable rooms currently occupied', 'Phòng mở bán đang có khách'))}
        </small>
      </div>
    </div>
    <p className="ov-note">
      {t(L('Vacant rooms may still require cleaning or inspection.', 'Phòng trống chưa chắc đã được kiểm tra vệ sinh.'))}
    </p>
  </Panel>;
}
function Legend({ items }: { items: { name: string; color: string; }[]; }) {
  return <div className="ov-chart-legend">
    {items.map(item => <span key={item.name}>
      <i style={{ background: item.color }} />
      {item.name}
    </span>)}
  </div>;
}
function Outlook({ values, go }: { values: NonNullable<OverviewData['forecast']>; go: Navigate; }) {
  const { t } = useLocale();
  const max = Math.max(1, ...values.flatMap(v => [v.arrivals, v.departures]));
  const step = 570 / Math.max(1, values.length);
  return <Panel title={t(L('Arrivals & departures', 'Lịch khách đến / đi'))} sub={t(L('Next 7 days · scheduled counts', '7 ngày tới · dự kiến theo ngày'))} onOpen={() => go(deskPath('arrivals'))} className="ov-outlook">
    <Legend items={[{ name: t(L('Arrivals', 'Khách đến')), color: '#7299b4' }, { name: t(L('Departures', 'Khách đi')), color: '#bca075' }]} />
    <svg className="ov-trend" viewBox="0 0 640 205" role="img" aria-label={t(L('Scheduled arrivals and departures', 'Biểu đồ khách đến và đi'))}>
      {Array.from({ length: Math.min(4, max + 1) }, (_, i) => {
        const v = Math.round(max * i / Math.max(1, Math.min(4, max + 1) - 1)); const y = 165 - v / max * 130; return <g key={i}>
          <line x1="42" x2="628" y1={y} y2={y} className="ov-gridline" />
          <text x="30" y={y + 4} textAnchor="end">
            {v}
          </text>
        </g>;
      })}
      {values.map((v, i) => {
        const x = 46 + step * (i + .5); return <g key={v.date}>
          <title>{v.date} · {t(L('Arrivals', 'Đến'))}: {v.arrivals} · {t(L('Departures', 'Đi'))}: {v.departures}</title>
          <rect x={x - 23} y={165 - v.arrivals / max * 130} width="20" height={v.arrivals / max * 130} rx="3" fill="#7299b4" />
          <rect x={x + 3} y={165 - v.departures / max * 130} width="20" height={v.departures / max * 130} rx="3" fill="#bca075" />
          <text x={x} y="187" textAnchor="middle">
            {dateLabel(v.date)}
          </text>
        </g>;
      })}
    </svg>
  </Panel>;
}
function Finance({ data, go }: { data: NonNullable<OverviewData['finance']>; go: Navigate; }) {
  const { t, language } = useLocale();
  const [period, setPeriod] = useState(7);
  const daily = data.daily.slice(-period);
  const sum = (key: 'collected' | 'refunded') => daily.reduce((a, v) => a + v[key], 0);
  const gross = sum('collected'), refunded = sum('refunded'), net = gross - refunded;
  const money = (n: number) => formatMoney(n, language);
  const report = () => go(`/reports?from=${daily[0].date}&to=${nextDay(daily[daily.length - 1].date)}`);
  const ledger = (kind = '', method = '') => go(`/payments?${new URLSearchParams({ section: 'ledger', kind, method, from: daily[0].date, to: nextDay(daily[daily.length - 1].date) })}`);
  const methods = ['VNPAY', 'CASH', 'BANK_TRANSFER', 'MOCK'].map((method, i) => ({ method, color: dayColor[i], value: daily.reduce((n, v) => n + (v.methods[method] ?? 0), 0), label: [L('VNPAY', 'VNPAY'), L('Cash', 'Tiền mặt'), L('Bank transfer', 'Chuyển khoản'), L('Mock', 'Mô phỏng')][i] })).filter(v => v.value > 0);
  const upper = Math.max(1000, ...daily.flatMap(d => [d.collected, d.refunded, d.collected - d.refunded]));
  const lower = Math.min(0, ...daily.map(d => d.collected - d.refunded));
  const y = (v: number) => 25 + (upper - v) / (upper - lower) * 170;
  const zero = y(0), step = 900 / daily.length, bar = Math.min(28, step * .32);
  const x = (i: number) => 78 + step * (i + .5);
  const debt = data.inHouseBalance + data.otherBalance;
  const series = [{ name: t(L('Collections', 'Thu tiền')), color: '#719b82' }, { name: t(L('Refunds', 'Hoàn tiền')), color: '#b76f65' }, { name: t(L('Net collections', 'Thực thu ròng')), color: 'var(--ov-gold)' }];
  return <>
    <h2 className="ov-section-title">
      {t(L('Finance & payments', 'Tài chính & thanh toán'))}
    </h2>
    <Panel title={t(L('Cash movement', 'Dòng tiền thực tế'))} sub={t(L('By recorded transaction date · not accounting revenue', 'Theo ngày ghi nhận giao dịch · không phải doanh thu kế toán'))} onOpen={report} className="ov-cashflow">
      <div className="ov-fin-top">
        <div>
          <small>
            {t(L('Net collections', 'Tiền thực thu ròng'))}
          </small>
          <strong>
            {money(net)}
          </strong>
        </div>
        <div className="ov-filter">
          {[7, 30].map(p => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>
            {p}
            {t(L('days', 'ngày'))}
          </button>)}
        </div>
      </div>
      <div className="ov-fin-metrics">
        {[{ name: L('Collections', 'Tổng thu'), value: gross, tone: 'green', open: () => ledger('PAYMENT') }, { name: L('Refunds', 'Đã hoàn'), value: refunded, tone: 'red', open: () => ledger('REFUND') }, { name: L('Net collections', 'Thực thu ròng'), value: net, tone: 'gold', open: report }].map(v => <button type="button" key={v.name.en} className={`ov-${v.tone}`} onClick={v.open}>
          <small>
            {t(v.name)}
          </small>
          <strong>
            {money(v.value)}
          </strong>
          <Icon name="arrow" size={15} />
        </button>)}
      </div>
      <Legend items={series} />
      <svg className="ov-cash-chart" viewBox="0 0 1000 230" role="img" aria-label={t(L('Collections, refunds and net cash by day', 'Biểu đồ thu tiền, hoàn tiền và thực thu ròng theo ngày'))}>
        {Array.from({ length: 5 }, (_, i) => {
          const v = lower + (upper - lower) * i / 4; return <g key={i}>
            <line className="ov-gridline" x1="75" x2="988" y1={y(v)} y2={y(v)} />
            <text x="67" y={y(v) + 4} textAnchor="end">
              {new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en', { notation: 'compact', maximumFractionDigits: 1 }).format(v)}
            </text>
          </g>;
        })}
        <line x1="75" x2="988" y1={zero} y2={zero} className="ov-zero-line" />
        {daily.map((v, i) => <g key={v.date}>
          <title>{v.date} · {t(L('Collected', 'Thu'))} {money(v.collected)} · {t(L('Refunded', 'Hoàn'))} {money(v.refunded)} · {t(L('Net', 'Ròng'))} {money(v.collected - v.refunded)}</title>
          <rect x={x(i) - bar - 2} y={y(v.collected)} width={bar} height={zero - y(v.collected)} rx="2" fill="#719b82" />
          <rect x={x(i) + 2} y={y(v.refunded)} width={bar} height={zero - y(v.refunded)} rx="2" fill="#b76f65" />
          {(period === 7 || i % 5 === 0 || i === daily.length - 1) && <text x={x(i)} y="218" textAnchor="middle">
            {dateLabel(v.date)}
          </text>}
        </g>)}
        <polyline points={daily.map((v, i) => `${x(i)},${y(v.collected - v.refunded)}`).join(' ')} fill="none" stroke="var(--ov-gold)" strokeWidth="2.5" strokeLinejoin="round" />
        {period === 7 && daily.map((v, i) => <circle key={v.date} cx={x(i)} cy={y(v.collected - v.refunded)} r="3" fill="var(--paper)" stroke="var(--ov-gold)" strokeWidth="2" />)}
      </svg>
      <p className="ov-note">
        {t(L('Only recorded collection and refund transactions are included.', 'Chỉ tính các giao dịch thu và hoàn tiền đã ghi nhận.'))}
      </p>
    </Panel>
    <div className="ov-pair">
      <Panel title={t(L('Balances & refunds', 'Công nợ & hoàn tiền'))} sub={t(L('Current obligations · excludes pending holds', 'Nghĩa vụ hiện tại · không gồm giữ chỗ chờ thanh toán'))} onOpen={() => go('/payments')}>
        <div className="ov-fin-top">
          <div>
            <small>
              {t(L('Outstanding balance', 'Còn phải thu'))}
            </small>
            <strong>
              {money(debt)}
            </strong>
          </div>
        </div>
        <div className="ov-debt-bar">
          <i style={{ width: `${debt ? data.inHouseBalance / debt * 100 : 0}%`, background: '#719b82' }} />
          <i style={{ width: `${debt ? data.otherBalance / debt * 100 : 0}%`, background: '#bca075' }} />
        </div>
        <div className="ov-legend-list">
          {[{ label: L('In-house balance', 'Công nợ khách đang lưu trú'), value: data.inHouseBalance, color: '#719b82' }, { label: L('Other booking balance', 'Công nợ đặt phòng khác'), value: data.otherBalance, color: '#bca075' }].map(v => <button key={v.label.en} type="button" onClick={() => go('/payments')}>
            <i style={{ background: v.color }} />
            <span>
              {t(v.label)}
            </span>
            <strong>
              {money(v.value)}
            </strong>
          </button>)}
        </div>
        <Task title={t(L('Refund review', 'Hoàn tiền cần đối soát'))} hint={t(L('Processing / review required', 'Đang xử lý / cần đối soát'))} count={data.refundReview} icon="refund" tone="gold" open={() => go('/payments?section=refunds&review=1')} />
      </Panel>
      <Panel title={t(L('Collection channels', 'Cơ cấu tiền thu'))} sub={t(L('Collection breakdown by method', 'Phân bổ theo phương thức thanh toán'))} onOpen={() => ledger('PAYMENT')}>
        <div className="ov-donut-row">
          <Donut values={methods.map(v => v.value)} colors={methods.map(v => v.color)} main={methods.length} label={t(L('Methods', 'Phương thức'))} />
          <div className="ov-legend-list">
            {methods.map(v => <button type="button" key={v.method} onClick={() => ledger('PAYMENT', v.method)}>
              <i style={{ background: v.color }} />
              <span>
                {t(v.label)}
              </span>
              <strong>
                {money(v.value)}
              </strong>
            </button>)}
            {!methods.length && <p className="ov-empty">
              {t(L('No recorded collections in this period.', 'Chưa ghi nhận thu tiền trong kỳ.'))}
            </p>}
          </div>
        </div>
        <div className="ov-panel-foot">{period} {t(L('days', 'ngày'))} · {t(L('Collections', 'Tổng thu'))}: <strong>
          {money(gross)}
        </strong></div>
      </Panel>
    </div>
  </>;
}

export function OverviewAtelier({ go }: { go: Navigate; }) {
  const { t, language } = useLocale();
  const { user } = useAdminAuth();
  const d = useData<OverviewData>('/admin/dashboard');
  const data = d.data;
  const operations = user?.role !== 'HOUSEKEEPING';
  const finance = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const navigate: Navigate = url => { if (user && canAccess(user.role, url.split('?')[0])) go(url); };
  useEffect(() => {
    if (!data || d.refreshing || d.refreshFailed) return;
    const deadline = Date.parse(data.nextBoundaryAt);
    if (!Number.isFinite(deadline)) return;
    const timer = window.setTimeout(d.reload, Math.max(1000, deadline - Date.now() + 250));
    const visible = () => { if (!document.hidden && Date.now() >= deadline) d.reload(); };
    document.addEventListener('visibilitychange', visible);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [data, d.refreshing, d.refreshFailed, d.reload]);
  const locale = language === 'vi' ? 'vi-VN' : 'en-GB';
  const hotelDate = data ? new Date(`${data.date}T00:00:00Z`) : null;
  const generatedAt = data ? new Date(data.generatedAt) : null;
  const dayLabel = hotelDate && Number.isFinite(hotelDate.getTime())
    ? new Intl.DateTimeFormat(locale, {
      timeZone: 'Asia/Ho_Chi_Minh',
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(hotelDate)
    : '—';
  const updatedTime = generatedAt && Number.isFinite(generatedAt.getTime())
    ? new Intl.DateTimeFormat(locale, {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(generatedAt)
    : '—';
  const syncFailed = d.failed || d.refreshFailed;
  const syncing = d.loading || d.refreshing;
  const syncText = syncing
    ? t(L('Updating…', 'Đang cập nhật…'))
    : syncFailed
      ? t(L('Update failed', 'Cập nhật thất bại'))
      : t(L('Last updated', 'Cập nhật lần cuối'));
  return <div className="page-stack ov-atelier">
    <header className="ov-signature-header">
      <PageHeader title={t(L('Overview', 'Tổng quan'))} action={<Button variant="secondary" icon="refresh" onClick={d.reload}>
        {t(L('Refresh', 'Tải lại'))}
      </Button>} />
      <div className="ov-signature-meta">
        <time className="ov-signature-date" dateTime={data?.date}>
          {dayLabel}
        </time>
        <div className={`ov-signature-sync${syncFailed && !syncing ? ' ov-signature-sync-error' : ''}`} role="status" aria-live="polite" aria-atomic="true">
          <Icon name={syncing ? 'refresh' : syncFailed ? 'info' : 'clock'} size={14} />
          <span>
            {syncText}
            {!syncing && !syncFailed ? `: ${updatedTime}` : ''}
          </span>
          {syncFailed && !syncing && data && <span className="ov-signature-last-time">
            · {t(L('Last updated', 'Lần cuối'))}: {updatedTime}
          </span>}
        </div>
      </div>
    </header>

    {d.loading && !data ? <LoadingRegion>
      <div className="ov-tiles">
        {Array.from({ length: operations ? 4 : 3 }, (_, i) => <div key={i} className="ov-tile">
          <Skeleton />
          <Skeleton width="35%" />
          <Skeleton />
        </div>)}
      </div>
      <div className="ov-pair">
        {[0, 1].map(i => <div key={i} className="ov-panel ov-loading-panel">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </div>)}
      </div>
    </LoadingRegion> : !data?.housekeeping ? <Panel title={t(L('Unable to load overview', 'Không thể tải tổng quan'))}>
      <Button onClick={d.reload}>
        {t(L('Retry', 'Thử lại'))}
      </Button>
    </Panel> : <>

      <div className={`ov-tiles ${operations ? '' : 'ov-tiles-three'}`}>

        {operations && <>
          <Tile title={t(L('Sellable rooms', 'Phòng mở bán'))} value={data.sellableRooms ?? 0} hint={t(L('Not vacant room count', 'Không phải số phòng trống'))} icon="bed" open={() => navigate(`/inventory?from=${data.date}`)} />
          <Tile title={t(L('Arrivals today', 'Khách đến hôm nay'))} value={data.arrivals ?? 0} hint={t(L('Awaiting check-in', 'Chờ nhận phòng'))} icon="arrivals" tone="blue" open={() => navigate(deskPath('arrivals', 'today'))} />
          <Tile title={t(L('Departures today', 'Khách đi hôm nay'))} value={data.departures ?? 0} hint={t(L('Awaiting check-out', 'Chờ trả phòng'))} icon="departures" open={() => navigate(deskPath('departures', 'today'))} />
        </>}

        <Tile title={t(L('Dirty rooms', 'Phòng cần dọn'))} value={data.housekeeping.dirty} hint={t(L('Needs cleaning', 'Cần vệ sinh'))} icon="info" tone="red" open={() => navigate(hkPath('DIRTY'))} />

        {!operations && <>
          <Tile title={t(L('Clean rooms', 'Đã dọn'))} value={data.housekeeping.clean} hint={t(L('Awaiting inspection', 'Chờ kiểm tra'))} icon="sparkles" tone="blue" open={() => navigate(hkPath('CLEAN'))} />
          <Tile title={t(L('Inspected rooms', 'Đã kiểm tra'))} value={data.housekeeping.inspected} hint={t(L('Cleaning readiness', 'Đạt chuẩn vệ sinh'))} icon="shield" tone="green" open={() => navigate(hkPath('INSPECTED'))} />
        </>}

      </div>

      <h2 className="ov-section-title">
        {t(operations ? L('Daily operations', 'Điều phối trong ngày') : L('Housekeeping', 'Buồng phòng'))}
      </h2>

      {operations && data.attention && data.inventory && data.forecast && data.agenda ? <>
        <div className="ov-pair">
          <div className="ov-desk-stack">
            <Panel title={t(L('Operational attention', 'Việc cần xử lý'))} sub={t(L('Items requiring attention', 'Các nghiệp vụ cần chú ý'))}>
              <Task title={t(L('Awaiting no-show', 'Chờ xác nhận không đến'))} hint={t(L('Expired arrival hold', 'Đã hết hạn giữ phòng'))} count={data.attention.noShow} icon="info" tone="red" open={() => navigate(deskPath('arrivals', 'no-show'))} />
              <Task title={t(L('Overdue check-outs', 'Quá hạn trả phòng'))} hint={t(L('Guest still checked in', 'Khách vẫn đang lưu trú'))} count={data.attention.overdue} icon="clock" tone="red" open={() => navigate(deskPath('departures', 'overdue'))} />
              <Task title={t(L('Pending payments', 'Chờ thanh toán'))} hint={t(L('Active payment holds', 'Giữ chỗ còn hiệu lực'))} count={data.attention.pending} icon="wallet" tone="gold" open={() => navigate('/reservations?status=PENDING')} />
              {data.attention.paymentReview > 0 && <Task title={t(L('Arrival payment review', 'Cần kiểm tra bảo đảm'))} hint={t(L('Insufficient payment guarantee', 'Chưa đủ khoản bảo đảm'))} count={data.attention.paymentReview} icon="info" tone="gold" open={() => navigate(deskPath('arrivals', 'payment-review'))} />}
            </Panel>
            <Panel title={t(L('Today at the front desk', 'Lịch lễ tân hôm nay'))} sub={`${data.arrivals} ${t(L('arrivals', 'lượt đến'))} · ${data.departures} ${t(L('departures', 'lượt đi'))}`} onOpen={() => navigate(deskPath('arrivals', 'today'))}>
              <div className="ov-agenda">
                {data.agenda.map(v => <button type="button" className="ov-task" key={v.code} onClick={() => navigate(deskPath(v.kind === 'arrival' ? 'arrivals' : 'departures', '', v.code))}>
                  <span className={`ov-icon ov-${v.kind === 'arrival' ? 'blue' : 'gold'}`}>
                    <Icon name={v.kind === 'arrival' ? 'key' : 'door'} />
                  </span>
                  <span className="ov-task-copy">
                    <strong>
                      {t(v.kind === 'arrival' ? L('Scheduled arrival', 'Khách đến dự kiến') : L('Scheduled departure', 'Khách đi dự kiến'))}
                    </strong>
                    <small>{new Intl.DateTimeFormat(language === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }).format(new Date(v.at))} · {t(L('Room', 'Phòng'))} {v.room} · {v.code}</small>
                  </span>
                  <Icon name="arrow" size={15} />
                </button>)}
                {!data.agenda.length && <p className="ov-empty">
                  {t(L('No pending arrivals or departures today.', 'Không có khách chờ nhận hoặc trả phòng hôm nay.'))}
                </p>}
              </div>
            </Panel>
          </div>
          <Housekeeping data={data.housekeeping} go={navigate} />
        </div>
        <div className="ov-pair">
          <Outlook values={data.forecast} go={navigate} />
          <Inventory data={data.inventory} date={data.date} go={navigate} />
        </div>
      </> : <Housekeeping data={data.housekeeping} go={navigate} />}

      {finance && data.finance && <Finance data={data.finance} go={navigate} />}

    </>}

  </div>;
}

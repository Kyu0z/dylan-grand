import type { ReactNode } from 'react';
import { Button, Card, Icon, TextInput } from '../components/ui';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { nextPickerValue } from '../lib/date-picker';
import { formatMoney, L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { displayDate } from './business-ui';
import { occupancyGeometry, reportDays, reportPreset, sameReportPeriod, validReportPeriod, type ReportMetrics, type ReportPeriod, type ReportPreset } from './report-folio-model';
import './report-folio.css';

const presets = [
  { key: 'today', label: L('Today', 'Hôm nay') },
  { key: 'last7', label: L('Last 7 days', '7 ngày gần nhất') },
  { key: 'monthToDate', label: L('Month to date', 'Tháng này đến hôm nay') },
  { key: 'lastMonth', label: L('Last month', 'Tháng trước') },
] satisfies { key: ReportPreset; label: ReturnType<typeof L> }[];

export function ReportingPeriod({ draft, applied, hotelDate, loading, onChange, onApply }: {
  draft: ReportPeriod;
  applied: ReportPeriod;
  hotelDate: string;
  loading: boolean;
  onChange: (period: ReportPeriod) => void;
  onApply: () => void;
}) {
  const { t, language } = useLocale();
  const valid = validReportPeriod(draft);
  const changed = !sameReportPeriod(draft, applied);
  const days = reportDays(applied);
  const number = new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en-GB');
  return (
    <Card className="report-period">
      <div className="report-period-identity">
        <div className="report-kicker"><Icon name="calendar" size={16} /> {t(L('Reporting period', 'Kỳ báo cáo'))}</div>
        <strong className="report-period-date">{displayDate(applied.from)} — {displayDate(applied.to)}</strong>
        <span className="report-meta">{number.format(days)} {t(L('days · end date excluded', 'ngày · không tính ngày kết thúc'))}</span>
      </div>
      <form className="report-period-form" onSubmit={event => { event.preventDefault(); if (valid && !loading) onApply(); }}>
        <div className="report-presets" aria-label={t(L('Quick period selection', 'Chọn nhanh kỳ báo cáo'))}>
          {presets.map(preset => {
            const period = reportPreset(preset.key, hotelDate);
            return <Button key={preset.key} type="button" variant="secondary" aria-pressed={sameReportPeriod(draft, period)} onClick={() => onChange(period)}>{t(preset.label)}</Button>;
          })}
        </div>
        <div className="report-period-controls">
          <TextInput type="date" label={t(L('From', 'Từ ngày'))} value={draft.from} required onChange={event => onChange({ ...draft, from: event.target.value })} />
          <TextInput type="date" label={t(L('To (exclusive)', 'Đến (không bao gồm)'))} value={draft.to} required min={nextPickerValue(draft.from, false)} onChange={event => onChange({ ...draft, to: event.target.value })} />
          <Button type="submit" icon="check" disabled={!valid || loading}>{t(L('Apply period', 'Áp dụng kỳ'))}</Button>
        </div>
        {!valid ? <p className="report-period-error" role="alert">{t(L('Select a valid period of 1–366 days.', 'Chọn kỳ hợp lệ từ 1–366 ngày.'))}</p> : changed ? <p className="report-meta" role="status">{t(L('Changes not applied. The report still shows the applied period.', 'Kỳ mới chưa áp dụng. Báo cáo vẫn hiển thị kỳ đã áp dụng.'))}</p> : null}
      </form>
    </Card>
  );
}

function FolioMetric({ label, value, detail, icon, className = '' }: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: string;
  className?: string;
}) {
  return (
    <div className={`report-metric ${className}`}>
      <div className="report-metric-label"><span>{label}</span>{icon && <Icon name={icon} size={16} />}</div>
      <strong className="report-metric-value">{value}</strong>
      {detail && <div className="report-meta">{detail}</div>}
    </div>
  );
}

export function GrandPerformanceFolio({ metrics }: { metrics: ReportMetrics }) {
  const { t, language } = useLocale();
  const fmt = (n: number) => new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en-GB', { maximumFractionDigits: 2 }).format(n);
  const money = (n: number) => formatMoney(n, language);
  const percent = `${fmt(metrics.occupancyPercent)}%`;
  const geometry = occupancyGeometry(metrics.occupancyPercent);
  const occupancyLabel = t(L('Booked occupancy', 'Công suất đặt'));
  const noInventory = metrics.availableRoomNights <= 0;
  const anomalousOccupancy = metrics.occupancyPercent < 0 || metrics.occupancyPercent > 100 || metrics.soldNights > metrics.availableRoomNights || metrics.soldNights < 0;
  return (
    <>
      <div className="report-folio-grid">
        <Card className="report-folio-room">
          <div className="report-kicker">01 / {t(L('Room performance', 'Hiệu suất phòng'))}</div>
          <h2>{t(L('Occupancy & capacity', 'Công suất & sức chứa'))}</h2>
          <div className="report-ring-row">
            <div className="report-ring" role="img" aria-label={`${occupancyLabel}: ${percent}`}>
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle className="report-ring-track" cx="60" cy="60" r="53" fill="none" strokeWidth="8" />
                {geometry > 0 && <circle className="report-ring-progress" cx="60" cy="60" r="53" fill="none" strokeWidth="8" strokeLinecap={geometry === 100 ? 'butt' : 'round'} pathLength="100" strokeDasharray={`${geometry} 100`} transform="rotate(-90 60 60)" />}
                <circle className="report-ring-inner" cx="60" cy="60" r="43" fill="none" strokeWidth="0.6" strokeDasharray="1 3" />
              </svg>
              <div className="report-ring-center" aria-hidden="true"><strong>{percent}</strong><span>{occupancyLabel}</span></div>
            </div>
            <div className="report-night-stats">
              <FolioMetric label={t(L('Booked room-nights', 'Đêm phòng đã đặt'))} value={fmt(metrics.soldNights)} />
              <FolioMetric label={t(L('Available room-nights', 'Đêm phòng có thể bán'))} value={fmt(metrics.availableRoomNights)} />
              <div className="report-capacity-bar" aria-hidden="true"><span style={{ width: `${geometry}%` }} /></div>
              <p className="report-meta">{t(L('Ratio of booked room-nights to sellable inventory in the period.', 'Tỷ lệ đêm đã đặt trên tồn mở bán trong kỳ.'))}</p>
            </div>
          </div>
          {(noInventory || anomalousOccupancy) && <div className="report-notice" role="status"><Icon name="info" size={17} /><div>
            {noInventory && <p>{t(L('No positive sellable room-night denominator. Occupancy and RevPAR retain the API values; the ratios are not meaningful without capacity.', 'Không có mẫu số đêm phòng có thể bán dương. Công suất và RevPAR giữ nguyên giá trị API; tỷ lệ không có ý nghĩa khi thiếu sức chứa.'))}</p>}
            {anomalousOccupancy && <p>{t(L('Booked nights and capacity are inconsistent or occupancy is out of range. Values are unchanged; chart geometry is limited to 0–100%.', 'Số đêm đã đặt và sức chứa không tương thích hoặc công suất ngoài giới hạn. Giữ nguyên số liệu; biểu đồ giới hạn trong 0–100%.'))}</p>}
          </div></div>}
          <div className="report-efficiency">
            <FolioMetric className="report-metric-card" label="ADR" value={money(metrics.adrVnd)} detail={<>{t(L('Booked room revenue / booked room-nights', 'Doanh thu phòng đã đặt / đêm phòng đã đặt'))}{metrics.soldNights === 0 && <p>{t(L('No booked nights; API value shown.', 'Không có đêm đã đặt; hiển thị giá trị API.'))}</p>}</>} />
            <FolioMetric className="report-metric-card" label="RevPAR" value={money(metrics.revparVnd)} detail={t(L('Booked room revenue / available room-nights', 'Doanh thu phòng đã đặt / đêm phòng có thể bán'))} />
          </div>
        </Card>
        <Card className="report-folio-finance">
          <div className="report-kicker">02 / {t(L('Commerce & cash', 'Thương mại & dòng tiền'))}</div>
          <FolioMetric className="report-metric-card report-revenue-hero" label={t(L('Booked room revenue', 'Doanh thu phòng đã đặt'))} value={money(metrics.roomRevenueVnd)} detail={t(L('Gross room rates before promotion discounts · By stay dates', 'Giá phòng gộp trước giảm giá ưu đãi · Theo ngày lưu trú'))} />
          <FolioMetric className="report-metric-card" label={t(L('Net payments', 'Tiền thu ròng'))} value={<span className={metrics.cashCollectedVnd < 0 ? 'report-negative' : undefined}>{money(metrics.cashCollectedVnd)}</span>} detail={t(L('Recorded payments less refunds · By transaction date', 'Thực thu đã ghi nhận trừ hoàn tiền · Theo ngày giao dịch'))} icon="wallet" />
          <FolioMetric className="report-no-show" label={t(L('No-show assessed charges', 'Khoản phải thu do không đến'))} value={money(metrics.noShowChargesVnd)} detail={t(L('By recorded no-show action date; not additional cash', 'Theo ngày xác nhận no-show; không phải tiền thu thêm'))} icon="receipt" />
          <div className="report-finance-note report-meta"><Icon name="info" size={16} /><span>{t(L('Financial measures use different date bases; do not add or subtract them to infer receivables.', 'Các chỉ số tài chính dùng cơ sở ngày khác nhau; không cộng hoặc trừ để suy ra công nợ.'))}</span></div>
        </Card>
      </div>
      <Card className="report-definitions">
        <details>
          <summary><Icon name="info" size={17} /><span>{t(L('Calculation methods & data notes', 'Phương pháp tính & lưu ý dữ liệu'))}</span></summary>
          <div className="report-definition-body">
            <p>{t(L('Booked room revenue is gross booked room revenue before promotion discounts by stay date, not recognized accounting revenue. Net payments are recorded receipts less refunds by transaction date (UTC+7). No-show assessed charges use the recorded no-show action date and are not additional cash receipts. Occupancy uses current sellable inventory and recorded maintenance blocks. Test transactions are not real revenue.', 'Doanh thu phòng đã đặt là tổng giá phòng trước giảm giá ưu đãi theo ngày lưu trú, không phải doanh thu kế toán đã ghi nhận. Tiền thu ròng là số thu đã ghi nhận trừ hoàn tiền theo ngày giao dịch (UTC+7). Khoản phải thu do không đến tính theo ngày xác nhận, không cộng thêm vào tiền thu ròng. Công suất dựa trên tồn phòng mở bán hiện tại và lịch bảo trì. Giao dịch thử nghiệm không phải doanh thu thực tế.'))}</p>
            <dl>
              <div><dt>{occupancyLabel}</dt><dd>{t(L('Booked room-nights / available room-nights × 100%', 'Đêm phòng đã đặt / đêm phòng có thể bán × 100%'))}</dd></div>
              <div><dt>ADR</dt><dd>{t(L('Booked room revenue / booked room-nights', 'Doanh thu phòng đã đặt / đêm phòng đã đặt'))}</dd></div>
              <div><dt>RevPAR</dt><dd>{t(L('Booked room revenue / available room-nights', 'Doanh thu phòng đã đặt / đêm phòng có thể bán'))}</dd></div>
            </dl>
          </div>
        </details>
      </Card>
    </>
  );
}

export function ReportFolioSkeleton() {
  return (
    <LoadingRegion>
      <div className="report-folio-grid">
        <Card className="report-folio-room">
          <Skeleton className="skeleton-title" width="45%" />
          <Skeleton className="skeleton-title" width="60%" />
          <div className="report-ring-row"><Skeleton className="report-ring-placeholder" /><div className="report-night-stats"><Skeleton width="80%" /><Skeleton className="skeleton-value" /><Skeleton width="80%" /><Skeleton className="skeleton-value" /><Skeleton /></div></div>
          <div className="report-efficiency">{[0, 1].map(i => <div className="report-metric-card" key={i}><Skeleton width="35%" /><Skeleton className="skeleton-value" /><Skeleton /></div>)}</div>
        </Card>
        <Card className="report-folio-finance"><Skeleton className="skeleton-title" width="55%" />{[0, 1, 2].map(i => <div className="report-metric-card" key={i}><Skeleton width="55%" /><Skeleton className="skeleton-value" /><Skeleton /></div>)}</Card>
      </div>
    </LoadingRegion>
  );
}

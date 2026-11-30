import type { ReactNode } from 'react';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { Metric, useTablePageSize } from './ui';

export function Skeleton({ className = '', width }: { className?: string; width?: string }) {
  return <span aria-hidden="true" className={`admin-skeleton ${className}`} style={{ width }} />;
}
export function LoadingRegion({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { t } = useLocale();
  return <div role="status" aria-busy="true" aria-label={t(L('Loading data', 'Đang tải dữ liệu'))} className={className}><div aria-hidden="true" className="skeleton-contents">{children}</div></div>;
}
export function TableSkeleton({ columns, count, calendar = false, pinnedFirst = false }: { columns: { key: string; title: ReactNode }[]; count?: number; calendar?: boolean; pinnedFirst?: boolean }) {
  const savedSize = useTablePageSize(columns.map(column => column.key));
  const rowCount = count ?? savedSize;
  return <div className={`table-wrap ledger-scroll${pinnedFirst || calendar ? ' ledger-pinned' : ''}${calendar ? ' ledger-calendar' : ''}`}><table className="data-table skeleton-table"><thead><tr>{columns.map(c => <th key={c.key}>{c.title}</th>)}</tr></thead><tbody>{Array.from({ length: rowCount }, (_, row) => <tr key={row}>{columns.map((c, i) => <td key={c.key}>{calendar && i > 0 ? <Skeleton className="skeleton-calendar-slot" /> : /status|active|published|sellable|role/i.test(c.key) ? <Skeleton className="skeleton-badge" /> : /action/i.test(c.key) ? <div className="skeleton-actions"><Skeleton className="skeleton-square" /><Skeleton className="skeleton-square" /></div> : <div className="skeleton-cell"><Skeleton width={i === 0 ? '85%' : `${60 + ((row + i) % 3) * 10}%`} />{/guest|member|name/i.test(c.key) && i < 2 && <Skeleton className="skeleton-small" width="65%" />}</div>}</td>)}</tr>)}</tbody></table></div>;
}
export function MetricSkeleton({ labels }: { labels: ReactNode[] }) {
  return <div className="metric-grid three">{labels.map((label, i) => <Metric key={i} label={label} value={<Skeleton className="skeleton-value" />} />)}</div>;
}
export function DetailSkeleton({ labels }: { labels: ReactNode[] }) {
  return <div className="live-details">{labels.map((label, i) => <div key={i}><span>{label || <Skeleton width="45%" />}</span><strong><Skeleton width={i % 2 ? '70%' : '90%'} /></strong></div>)}</div>;
}
export function CalendarSkeleton() {
  return <div className="pricing-calendar-scroll"><div className="pricing-calendar">{Array.from({ length: 7 }, (_, i) => <Skeleton key={`heading-${i}`} width="65%" />)}{Array.from({ length: 35 }, (_, i) => <div className="pricing-day skeleton-day" key={i}><Skeleton width="25%" /><Skeleton width="85%" /></div>)}</div></div>;
}
export function PlanSkeleton() {
  return <div className="pricing-plan-grid">{[0, 1].map(i => <section key={i} className="panel skeleton-stack"><Skeleton className="skeleton-title" width="55%" /><Skeleton className="skeleton-value" /><DetailSkeleton labels={Array.from({ length: 5 }, () => null)} /></section>)}</div>;
}
export function FormSkeleton({ count = 2 }: { count?: number }) {
  return <div className="skeleton-stack"><Skeleton className="skeleton-title" width="65%" />{Array.from({ length: count }, (_, i) => <div className="skeleton-stack" key={i}><Skeleton width="30%" /><Skeleton className="skeleton-field" /></div>)}<Skeleton className="skeleton-field" /></div>;
}

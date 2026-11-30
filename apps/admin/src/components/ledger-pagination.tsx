import { useLocale } from '../lib/locale';
import { L } from '../lib/domain';
import { PAGE_SIZES, pageRange, type PageControl } from '../lib/pagination';
import { NativeSelect } from './ui';

export function LedgerPagination({ page, pageSize, totalItems, totalPages, onPage, onPageSize }: PageControl) {
  const { t, language } = useLocale();
  const { first, last } = pageRange({ page, pageSize, totalItems, totalPages });
  const format = (value: number) => value.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-GB');
  const controls = [
    { key: 'first', label: L('First page', 'Trang đầu'), target: 1, disabled: page <= 1 },
    { key: 'prev', label: L('Previous page', 'Trang trước'), target: page - 1, disabled: page <= 1 },
    { key: 'next', label: L('Next page', 'Trang sau'), target: page + 1, disabled: page >= totalPages },
    { key: 'last', label: L('Last page', 'Trang cuối'), target: totalPages, disabled: page >= totalPages },
  ];
  const button = (item: typeof controls[number]) => <button key={item.key} className="ledger-nav-button" type="button" aria-label={t(item.label)} title={t(item.label)} disabled={item.disabled} onClick={() => onPage(item.target)}>
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {item.key === 'first' ? <path d="m13 6-6 6 6 6m6-12-6 6 6 6" /> : item.key === 'prev' ? <path d="m15 6-6 6 6 6" /> : item.key === 'next' ? <path d="m9 6 6 6-6 6" /> : <path d="m5 6 6 6-6 6m6-12 6 6-6 6" />}
    </svg>
  </button>;
  return <nav className="ledger-pagination" aria-label={t(L('Table pagination', 'Phân trang bảng'))}>
    <div className="ledger-records" aria-live="polite">
      <span>{t(L('Total records', 'Tổng bản ghi'))}</span>
      <div><strong>{format(totalItems)}</strong><span> · {format(first)}–{format(last)}</span></div>
    </div>
    <div className="ledger-controls">
      <div className="ledger-page-size">
        <NativeSelect label={t(L('Rows per page', 'Số dòng mỗi trang'))} value={String(pageSize)} choices={PAGE_SIZES.map(size => ({ value: String(size), label: String(size) }))} onChange={event => onPageSize(Number(event.target.value))} />
      </div>
      <div className="ledger-navigation">
        {button(controls[0])}{button(controls[1])}
        <span className="ledger-page-number" aria-live="polite">{t(L('Page', 'Trang'))} <strong>{totalPages ? format(page) : '0'}</strong> / {format(totalPages)}</span>
        {button(controls[2])}{button(controls[3])}
      </div>
    </div>
    <div className="ledger-progress" aria-hidden="true"><span style={{ width: `${totalPages ? page / totalPages * 100 : 0}%` }} /></div>
  </nav>;
}

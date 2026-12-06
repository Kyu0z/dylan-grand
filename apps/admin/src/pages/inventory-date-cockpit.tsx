import { Button, Card, Icon, SearchBox, TextInput } from '../components/ui';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { displayDate, plusDays, today } from './business-ui';
import './inventory-date-cockpit.css';

type InventoryDateCockpitProps = {
  from: string;
  length: number;
  search: string;
  onFromChange: (value: string) => void;
  onLengthChange: (value: number) => void;
  onSearchChange: (value: string) => void;
};

export function InventoryDateCockpit({
  from,
  length,
  search,
  onFromChange,
  onLengthChange,
  onSearchChange,
}: InventoryDateCockpitProps) {
  const { language, t } = useLocale();
  const month = new Intl.DateTimeFormat(language === 'vi' ? 'vi-VN' : 'en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${from}T00:00:00Z`));
  const lastDay = plusDays(from, length - 1);
  const range = `${displayDate(from)} – ${displayDate(lastDay)}`;

  return (
    <Card className="inventory-date-cockpit">
      <div className="inventory-cockpit-layout">
        <div className="inventory-cockpit-date" aria-live="polite" aria-atomic="true">
          <span className="inventory-cockpit-day" aria-hidden="true">{from.slice(8, 10)}</span>
          <div className="inventory-cockpit-date-copy">
            <span className="inventory-cockpit-eyebrow">{t(L('Start date', 'Ngày bắt đầu'))}</span>
            <strong className="inventory-cockpit-month">{month}</strong>
            <span className="inventory-cockpit-range">{range}</span>
          </div>
        </div>
        <div className="inventory-cockpit-tools">
          <div className="inventory-cockpit-controls">
            <div className="inventory-cockpit-nav" role="group" aria-label={t(L('Calendar navigation', 'Điều hướng lịch'))}>
              <button
                type="button"
                className="btn btn-secondary inventory-cockpit-step"
                aria-label={t(L('Previous period', 'Khoảng ngày trước'))}
                title={t(L('Previous period', 'Khoảng ngày trước'))}
                onClick={() => onFromChange(plusDays(from, -length))}
              >
                <Icon name="left" />
              </button>
              <TextInput
                type="date"
                aria-label={t(L('Start date', 'Ngày bắt đầu'))}
                value={from}
                onChange={event => {
                  if (event.target.value) onFromChange(event.target.value);
                }}
              />
              <button
                type="button"
                className="btn btn-secondary inventory-cockpit-step"
                aria-label={t(L('Next period', 'Khoảng ngày sau'))}
                title={t(L('Next period', 'Khoảng ngày sau'))}
                onClick={() => onFromChange(plusDays(from, length))}
              >
                <Icon name="right" />
              </button>
            </div>
            <div className="inventory-cockpit-period" role="group" aria-label={t(L('Calendar length', 'Số ngày hiển thị'))}>
              {[7, 14].map(days => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={length === days}
                  onClick={() => onLengthChange(days)}
                >
                  {days} {t(L('days', 'ngày'))}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="secondary"
              className="inventory-cockpit-today"
              onClick={() => onFromChange(today())}
            >
              {t(L('Today', 'Hôm nay'))}
            </Button>
          </div>
          <div className="inventory-cockpit-search">
            <SearchBox value={search} onChange={onSearchChange} placeholder={t(L('Search room', 'Tìm phòng'))} />
            <span className="inventory-cockpit-range">
              {t(L(`${length}-day view`, `Lịch ${length} ngày`))}
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}

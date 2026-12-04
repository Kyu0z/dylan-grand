import type { ReactNode } from 'react';
import { Button, Icon } from '../components/ui';
import type { Localized } from '../lib/domain';
import { useLocale } from '../lib/locale';
import type { FolioActionReason } from '../lib/folio-availability';

type FolioTone = 'pay' | 'adjust' | 'service' | 'refund';

export function FolioAction({ label, icon, tone, reason, onClick, compact = false }: {
  label: Localized;
  icon: string;
  tone: FolioTone;
  reason?: FolioActionReason;
  onClick: () => void;
  compact?: boolean;
}) {
  const { t } = useLocale();
  return <div className={`folio-action-item${compact ? ' is-compact' : ''}`}>
    <Button type="button" variant="secondary" className={`folio-action folio-action-${tone}`} icon={icon} disabled={Boolean(reason)} onClick={onClick}>
      {t(label)}
    </Button>
    {reason && <span className="folio-action-reason"><Icon name="info" size={13} />{t(reason)}</span>}
  </div>;
}

export function FolioSection({ title, icon, count, children }: {
  title: Localized;
  icon: string;
  count?: number;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return <section className="folio-section">
    <div className="folio-section-heading">
      <Icon name={icon} size={18} />
      <h3>{t(title)}</h3>
      {count !== undefined && <span className="folio-section-count">{count} {t({ en: 'records', vi: 'bản ghi' })}</span>}
    </div>
    <div className="folio-section-content">{children}</div>
  </section>;
}

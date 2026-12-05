import { useLocale } from '../lib/locale';
import { useAdminAuth } from '../lib/admin-auth';
import { L } from '../lib/domain';
import { Icon } from './ui';
import './guest-contact.css';

export function GuestContact({ phone, email }: { phone?: unknown; email?: unknown }) {
  const { t } = useLocale();
  const { notify } = useAdminAuth();
  const items = [{ value: phone, kind: 'phone', label: L('Copy phone number', 'Sao chép số điện thoại') }, { value: email, kind: 'email', label: L('Copy email', 'Sao chép email') }].flatMap(item => typeof item.value === 'string' && item.value.trim() ? [{ ...item, value: item.value.trim() }] : []);
  if (!items.length) return null;
  return <div className="guest-inline-contact">{items.map(item => <button key={item.kind} type="button" title={t(item.label)} aria-label={`${t(item.label)}: ${item.value}`} onClick={async () => {
    try { await navigator.clipboard.writeText(item.value); notify(t(L('Copied to clipboard.', 'Đã sao chép.'))); }
    catch { notify(t(L('Unable to copy.', 'Không thể sao chép.')), true); }
  }}>
    {item.kind === 'phone' ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 18 18 0 0 1-7.9-2.8 18 18 0 0 1-5.6-5.6A18 18 0 0 1 3.5 5.6 2 2 0 0 1 5.5 3h3a2 2 0 0 1 2 1.7l.5 3a2 2 0 0 1-.6 1.8l-1.3 1.3a14 14 0 0 0 5.6 5.6l1.3-1.3a2 2 0 0 1 1.8-.6l3 .5a2 2 0 0 1 1.2 1.9Z" /></svg> : <Icon name="mail" size={15} />}<span>{item.value}</span>
  </button>)}</div>;
}

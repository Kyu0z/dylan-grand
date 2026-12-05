import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { NativeSelect } from './ui';
import { useAdminAuth } from '../lib/admin-auth';
import { useLocale } from '../lib/locale';

export type OptionSource = 'room-types' | 'published-room-types' | 'physical-rooms' | 'reservations' | 'services';
type Option = {
  value: string;
  labelEn: string;
  labelVi: string;
  disabled?: boolean;
  detailEn?: string;
  detailVi?: string;
  bookingStatus?: string;
};
type OptionPage = { items: Option[]; nextCursor: string | null; selected: Option | null; };
type Props = Omit<ComponentProps<typeof NativeSelect>, 'choices' | 'remote'> & ({ source: OptionSource; endpoint?: never; } | { endpoint: string; source?: never; }) & { refreshKey?: number; choices?: { value: string; label: string; }[]; onValidityChange?: (valid: boolean, pending: boolean, detail?: string) => void; };

/** Fetch at most five options at a time. A selected value outside the first page
 * is resolved separately so deep links and existing edits retain their labels. */
export function RemoteSelect({ source, endpoint, refreshKey = 0, choices = [], onValidityChange, ...props }: Props) {
  const { api } = useAdminAuth();
  const { language } = useLocale();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Option[]>([]);
  const [pinned, setPinned] = useState<Option | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursor = useRef<string | null>(null);
  const pending = useRef(false);
  const generation = useRef(0);
  const query = useRef('');
  const selected = useRef('');
  const selectedValue = typeof props.value === 'string' ? props.value : '';
  selected.current = choices.some(choice => choice.value === selectedValue) ? '' : selectedValue;
  const load = useCallback(async () => {
    if (pending.current) return;
    const run = generation.current;
    pending.current = true;
    setLoading(true);
    setFailed(false);
    try {
      const params = new URLSearchParams();
      if (query.current) params.set('search', query.current);
      if (cursor.current) params.set('cursor', cursor.current);
      if (!cursor.current && selected.current) params.set('selected', selected.current);
      const first = !cursor.current;
      const data = await api<OptionPage>(`${endpoint ?? `/admin/options/${source}`}?${params}`, { silentError: true });
      if (run !== generation.current) return;
      if (!Array.isArray(data.items) || (data.nextCursor !== null && typeof data.nextCursor !== 'string')) throw new Error('Invalid options page');
      setItems(old => [...new Map([...old, ...data.items].map(item => [item.value, item])).values()]);
      if (first) setPinned(data.selected ?? null);
      cursor.current = data.nextCursor;
      setHasMore(data.nextCursor !== null);
    } catch {
      if (run === generation.current) setFailed(true);
    } finally {
      if (run === generation.current) { pending.current = false; setLoading(false); }
    }
  }, [api, source, endpoint]);
  useEffect(() => {
    generation.current++;
    pending.current = false;
    cursor.current = null;
    query.current = search.trim();
    setItems([]);
    setPinned(null);
    setHasMore(false);
    setFailed(false);
    setLoading(true);
    const timer = window.setTimeout(() => void load(), search ? 250 : 0);
    return () => { window.clearTimeout(timer); generation.current++; pending.current = false; };
  }, [search, load, refreshKey]);
  const selectedItem = items.find(item => item.value === selectedValue) ?? (pinned?.value === selectedValue ? pinned : null);
  const selectedDetail = selectedItem?.disabled ? (language === 'vi' ? selectedItem.detailVi : selectedItem.detailEn) : undefined;
  useEffect(() => { onValidityChange?.(!loading && !failed && Boolean(selectedItem && !selectedItem.disabled), loading, selectedDetail); }, [onValidityChange, loading, failed, selectedItem, selectedDetail]);
  const toChoice = (item: Option) => ({
    value: item.value,
    label: language === 'vi' ? item.labelVi : item.labelEn,
    disabled: item.disabled,
    detail: language === 'vi' ? item.detailVi : item.detailEn,
    bookingStatus: item.bookingStatus,
  });
  const options = [...choices, ...items.map(toChoice)];
  if (selectedItem && !options.some(option => option.value === selectedItem.value)) options.unshift(toChoice(selectedItem));
  return <NativeSelect {...props} choices={options} remote={{ search, onSearch: value => { if (value !== search) { generation.current++; pending.current = false; setLoading(true); setSearch(value); } }, loading, failed, hasMore, loadMore: () => { if (!loading && (failed || hasMore)) void load(); } }} />;
}

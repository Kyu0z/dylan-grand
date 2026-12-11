'use client';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/icons';
import { DateField, SelectField } from '@/components/form-controls';
import { useI18n } from '@/components/language-provider';
import { apiRequest } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-auth';
import { addDays, dayISO, money } from '@/lib/data';
import { bookingStatus, type Availability, type BookingRecord, type Hotel, type RoomRecord, type Service } from '@/lib/live-data';
import { policies } from '@/lib/policies';
import { ConciergeCard, type ConciergeResult, type StayQuery } from './concierge-cards';
import './concierge.css';
const base = (process.env.NEXT_PUBLIC_API_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:4000/api/v1' : '')).replace(/\/+$/, '');
type Cancellation = {
  cancellationFeeVnd: number;
  refundDueVnd: number;
  outstandingVnd: number;
};
type BookingPage = {
  items: BookingRecord[];
  nextCursor: string | null;
};
type DirectView = 'chat' | 'rooms' | 'availability' | 'services' | 'hotel' | 'policy' | 'bookings';
function ConciergeLogo() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="dgc-logo"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 6h13a17 17 0 0 1 0 34h-4l-9 5V6Z" strokeWidth={2.7} />
      <path d="M15 12h7a11 11 0 0 1 0 22h-7" strokeWidth={2.1} />
      <path
        d="M24 16c.7 4.1 1.9 5.3 6 6-4.1.7-5.3 1.9-6 6-.7-4.1-1.9-5.3-6-6 4.1-.7 5.3-1.9 6-6Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
export default function ConciergePanel() {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<DirectView>('chat');
  const [input, setInput] = useState('');
  const [direct, setDirect] = useState<ConciergeResult | null>(null);
  const [directBusy, setDirectBusy] = useState(false);
  const [directError, setDirectError] = useState(false);
  const [token, setToken] = useState<string | undefined>();
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<BookingRecord | null>(null);
  const [cancellation, setCancellation] = useState<Cancellation | null>(null);
  const [stay, setStay] = useState<StayQuery>(() => ({ checkIn: dayISO(), checkOut: addDays(dayISO(), 1), adults: 2, children: 0 }));
  const operation = useRef(0);
  const transport = useMemo(() => new DefaultChatTransport({
    api: `${base}/concierge/chat`,
    credentials: 'omit',
    // No JWT, direct workflow data, client-supplied tools or reasoning leave this route.
    prepareSendMessagesRequest: ({ messages, body }) => {
      const history = [];
      for (const message of messages) {
        if (message.role !== 'user' && message.role !== 'assistant')
          continue;
        const text = message.parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
        if (!text)
          continue;
        history.push({ role: message.role, parts: [{ type: 'text', text }] });
      }
      return { body: { locale: body?.locale ?? 'en', messages: history } };
    },
  }), []);
  const { messages, sendMessage, status, error, stop, setMessages, clearError } = useChat({ transport });
  const busy = status === 'streaming' || status === 'submitted';
  useEffect(() => {
    const sync = () => setToken(getCustomerToken());
    sync();
    window.addEventListener('dylan-storage', sync);
    return () => window.removeEventListener('dylan-storage', sync);
  }, []);
  useEffect(() => {
    ++operation.current;
    setBookings([]);
    setCursor(null);
    setSelected(null);
    setCancellation(null);
    setDirectBusy(false);
    setDirectError(false);
  }, [token]);
  useEffect(() => {
    if (open && view === 'chat')
      bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, open, view]);
  useEffect(() => {
    if (!open)
      return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [open]);
  const close = () => {
    if (busy)
      void stop();
    dialog.current?.close();
    setOpen(false);
    launcher.current?.focus();
  };
  const show = () => { dialog.current?.showModal(); setOpen(true); };
  const reset = () => { void stop(); setMessages([]); clearError(); setInput(''); };
  const run = async (work: () => Promise<void>) => {
    const requestId = operation.current;
    setDirectBusy(true);
    setDirectError(false);
    try {
      await work();
    }
    catch {
      if (operation.current === requestId)
        setDirectError(true);
    }
    finally {
      if (operation.current === requestId)
        setDirectBusy(false);
    }
  };
  const go = async (next: DirectView) => {
    ++operation.current;
    setView(next);
    setDirect(null);
    setDirectError(false);
    setDirectBusy(false);
    setSelected(null);
    setCancellation(null);
    const requestId = operation.current;
    if (next === 'rooms' || next === 'services' || next === 'hotel') {
      await run(async () => {
        let result: ConciergeResult;
        if (next === 'rooms') {
          const { data } = await apiRequest<RoomRecord[]>('/rooms', { notifications: 'none' });
          result = { kind: 'rooms', items: data.map(r => ({ ...r, imageUrl: r.imageUrls[0] })) };
        }
        else if (next === 'services') {
          const { data } = await apiRequest<Service[]>('/services', { notifications: 'none' });
          result = { kind: 'services', items: data };
        }
        else {
          const { data } = await apiRequest<Hotel>('/hotel', { notifications: 'none' });
          result = { kind: 'hotel', ...data };
        }
        if (operation.current === requestId)
          setDirect(result);
      });
    }
    else if (next === 'bookings') {
      setBookings([]);
      setCursor(null);
      if (getCustomerToken())
        await loadBookings(null);
    }
  };
  const loadBookings = async (nextCursor: string | null) => {
    const auth = getCustomerToken();
    if (!auth)
      return;
    const requestId = ++operation.current;
    await run(async () => {
      const { data } = await apiRequest<BookingPage>(`/me/bookings${nextCursor ? `?cursor=${encodeURIComponent(nextCursor)}` : ''}`, { token: auth, notifications: 'none' });
      if (getCustomerToken() !== auth || operation.current !== requestId)
        return;
      setBookings(old => nextCursor ? [...old, ...data.items] : data.items);
      setCursor(data.nextCursor);
    });
  };
  const bookingDetail = async (code: string) => {
    const auth = getCustomerToken();
    if (!auth)
      return;
    const requestId = ++operation.current;
    setCancellation(null);
    await run(async () => {
      const { data } = await apiRequest<BookingRecord>(`/me/bookings/${encodeURIComponent(code)}`, { token: auth, notifications: 'none' });
      if (getCustomerToken() === auth && operation.current === requestId)
        setSelected(data);
    });
  };
  const cancelQuote = async (code: string) => {
    const auth = getCustomerToken();
    if (!auth)
      return;
    const requestId = ++operation.current;
    await run(async () => {
      const { data } = await apiRequest<Cancellation>(`/bookings/${encodeURIComponent(code)}/cancel/quote`, { method: 'POST', token: auth, body: {}, notifications: 'none' });
      if (getCustomerToken() === auth && operation.current === requestId)
        setCancellation(data);
    });
  };
  const search = async (event: FormEvent) => {
    event.preventDefault();
    const requestId = ++operation.current;
    setDirect(null);
    await run(async () => {
      const params = new URLSearchParams({ checkIn: stay.checkIn, checkOut: stay.checkOut, adults: String(stay.adults), children: String(stay.children) });
      const { data } = await apiRequest<Availability>(`/availability?${params}`, { notifications: 'none' });
      if (operation.current === requestId)
        setDirect({ kind: 'availability', ...data, ...stay });
    });
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || busy || !base)
      return;
    setInput('');
    clearError();
    void sendMessage({ text }, { body: { locale } }).catch(() => { });
  };
  const quick: {
    view: DirectView;
    en: string;
    vi: string;
    icon: 'bed' | 'dining' | 'mail' | 'lock' | 'check' | 'sparkle';
  }[] = [
    { view: 'rooms', en: 'Rooms & suites', vi: 'Hạng phòng', icon: 'bed' },
    { view: 'availability', en: 'Check availability', vi: 'Kiểm tra phòng trống', icon: 'check' },
    { view: 'services', en: 'Experiences', vi: 'Dịch vụ', icon: 'dining' },
    { view: 'policy', en: 'Booking policy', vi: 'Chính sách đặt phòng', icon: 'sparkle' },
    { view: 'bookings', en: 'My reservations', vi: 'Đặt phòng của tôi', icon: 'lock' },
    { view: 'hotel', en: 'Hotel information', vi: 'Thông tin khách sạn', icon: 'mail' },
  ];
  return <>
  <button ref={launcher} type="button" className="site-floating-button dgc-launcher" aria-label={tr('Open AI concierge', 'Mở trợ lý khách sạn AI')} aria-haspopup="dialog" aria-expanded={open} onClick={show}><ConciergeLogo /></button>
  <dialog ref={dialog} className="dgc-panel" aria-labelledby="dgc-title" onCancel={event => { event.preventDefault(); close(); }} onClose={() => setOpen(false)} onClick={event => { if (event.target === event.currentTarget) {
    const r = event.currentTarget.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
      close();
  } }}>
   <header className="dgc-header">
    <span className="dgc-emblem"><ConciergeLogo /></span>
    <div className="dgc-heading"><small>DYLAN GRAND HOTEL</small><h2 id="dgc-title">The Dylan Concierge</h2><span>{tr('AI hotel assistant', 'Trợ lý khách sạn AI')}</span></div>
    <button type="button" aria-label={tr('New conversation', 'Hội thoại mới')} onClick={reset} disabled={busy}><Icon name="plus" size={21}/></button>
    <button type="button" aria-label={tr('Close concierge', 'Đóng trợ lý')} onClick={close}><Icon name="close" size={22}/></button>
   </header>
   <nav className="dgc-tabs" aria-label={tr('Concierge services', 'Tiện ích trợ lý')}>
    <button type="button" aria-current={view === 'chat' ? 'page' : undefined} onClick={() => void go('chat')}>{tr('Conversation', 'Trò chuyện')}</button>
    <button type="button" aria-current={view === 'bookings' ? 'page' : undefined} onClick={() => void go('bookings')}>{tr('My reservations', 'Đặt phòng của tôi')}</button>
   </nav>
   <div className="dgc-content">
    {view === 'chat' ? <>
     <div className="dgc-intro"><span className="dgc-kicker">{tr('AT YOUR SERVICE', 'LUÔN SẴN SÀNG PHỤC VỤ')}</span><h3>{tr('A stay, thoughtfully planned.', 'Một kỳ nghỉ thật trọn vẹn.')}</h3><p>{tr('Ask me about rooms, rates, experiences or hotel policies. You can also use the quick actions below without AI.', 'Hỏi về hạng phòng, giá, trải nghiệm hoặc chính sách. Các tiện ích bên dưới hoạt động không cần AI.')}</p></div>
     <div className="dgc-quick">{quick.map(item => <button type="button" key={item.view} onClick={() => void go(item.view)}><Icon name={item.icon} size={18}/><span>{tr(item.en, item.vi)}</span><Icon name="arrow-up-right" size={14}/></button>)}</div>
     <div className="dgc-messages" aria-live="polite">{messages.map(message => <article key={message.id} className={`dgc-message dgc-${message.role}`}>
      <small>{message.role === 'user' ? tr('You', 'Quý khách') : 'Dylan Concierge'}</small>
      {message.parts.map((part, index) => {
          if (part.type === 'text')
            return <p className="dgc-text" key={index}>{part.text}</p>;
          if ('state' in part && part.state === 'output-available' && 'output' in part && part.type.startsWith('tool-'))
            return <ConciergeCard key={index} result={part.output as ConciergeResult} close={close}/>;
          if ('state' in part && part.state === 'output-error')
            return <p key={index}>{tr('Unable to verify this information.', 'Chưa thể xác minh thông tin này.')}</p>;
          return null;
        })}
     </article>)}</div>
     {busy && <p className="dgc-status" role="status">{tr('Checking details…', 'Đang kiểm tra thông tin…')}</p>}
     {error && <div className="dgc-notice" role="alert">{error.message.includes('CONCIERGE_PROVIDER_RATE_LIMIT') ? tr('Groq has reached its usage limit. Please try again later.', 'Groq đã đạt giới hạn sử dụng. Vui lòng thử lại sau.') : tr('The AI response could not be completed. Verified results above remain available. Quick actions still work.', 'AI chưa hoàn tất câu trả lời. Kết quả đã xác minh ở trên vẫn có thể sử dụng. Các tiện ích nhanh vẫn hoạt động.')} <button type="button" onClick={clearError}>{tr('Dismiss', 'Đóng thông báo')}</button></div>}
     <div ref={bottom}/>
    </> : <>
     <button className="dgc-back" type="button" onClick={() => void go('chat')}><Icon name="arrow-left" size={16}/> {tr('Back to conversation', 'Quay lại trò chuyện')}</button>
     <h3 className="dgc-section-title">{tr(quick.find(item => item.view === view)?.en ?? '', quick.find(item => item.view === view)?.vi ?? '')}</h3>
     {view === 'availability' && <form className="dgc-search" onSubmit={search}>
      <DateField label={tr('Check-in', 'Nhận phòng')} value={stay.checkIn} minDate={dayISO()} onValueChange={value => setStay(s => ({ ...s, checkIn: value, checkOut: s.checkOut <= value ? addDays(value, 1) : s.checkOut }))}/>
      <DateField label={tr('Check-out', 'Trả phòng')} value={stay.checkOut} minDate={addDays(stay.checkIn, 1)} maxDate={addDays(stay.checkIn, 30)} onValueChange={value => setStay(s => ({ ...s, checkOut: value }))}/>
      <SelectField label={tr('Adults', 'Người lớn')} value={String(stay.adults)} options={Array.from({ length: 6 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} onValueChange={value => setStay(s => ({ ...s, adults: Number(value) }))}/>
      <SelectField label={tr('Children', 'Trẻ em')} value={String(stay.children)} options={Array.from({ length: 7 }, (_, i) => ({ value: String(i), label: String(i) }))} onValueChange={value => setStay(s => ({ ...s, children: Number(value) }))}/>
      <button className="dgc-primary" disabled={directBusy} type="submit">{tr('Check availability', 'Kiểm tra phòng trống')}</button>
     </form>}
     {view === 'policy' && <div className="dgc-card-stack">{policies.booking.sections.map(section => <div className="dgc-card" key={section.heading[0]}><h3>{section.heading[locale === 'vi' ? 1 : 0]}</h3><p>{section.body[locale === 'vi' ? 1 : 0]}</p></div>)}<Link href="/booking-policy" onClick={close}>{tr('Full policy', 'Xem chính sách đầy đủ')}</Link></div>}
     {direct && <ConciergeCard result={direct} close={close}/>}
     {view === 'bookings' && <div className="dgc-card-stack">
      <p>{tr('Private information is retrieved directly from your account, not sent to AI.', 'Thông tin riêng được lấy trực tiếp từ tài khoản, không gửi tới AI.')}</p>
      {!token ? <Link className="dgc-primary" href="/account" onClick={close}>{tr('Sign in to view reservations', 'Đăng nhập để xem đặt phòng')}</Link> : <>
       <button className="dgc-back" type="button" disabled={directBusy} onClick={() => void loadBookings(null)}>{tr('Refresh reservations', 'Tải lại đặt phòng')}</button>
       {!bookings.length && !directBusy && !directError && <p>{tr('No reservations found.', 'Chưa có đặt phòng.')}</p>}
       {bookings.map(b => <button type="button" className="dgc-card dgc-booking" key={b.code} disabled={directBusy} onClick={() => void bookingDetail(b.code)}><small>{b.code}</small><h3>{tr(b.roomType.nameEn, b.roomType.nameVi)}</h3><p>{b.checkIn.slice(0, 10)} — {b.checkOut.slice(0, 10)}</p><span>{bookingStatus(b.status, locale)}</span><strong>{money(b.totalVnd)}</strong></button>)}
       {cursor && <button type="button" className="dgc-primary" disabled={directBusy} onClick={() => void loadBookings(cursor)}>{tr('Load more', 'Tải thêm')}</button>}
       {selected && <div className="dgc-card"><small>{selected.code}</small><h3>{tr('Reservation balance', 'Công nợ đặt phòng')}</h3>{[[tr('Total', 'Tổng cộng'), selected.totalVnd], [tr('Due', 'Phải thu'), selected.dueVnd], [tr('Paid', 'Đã trả'), selected.paidVnd], [tr('Balance', 'Còn lại'), selected.balanceVnd]].map(([label, value]) => <div className="dgc-line" key={label}><span>{label}</span><strong>{money(Number(value))}</strong></div>)}
        {selected.canCancel && <button type="button" className="dgc-primary" disabled={directBusy} onClick={() => void cancelQuote(selected.code)}>{tr('Check cancellation fee', 'Kiểm tra phí hủy')}</button>}
        {cancellation && <div className="dgc-notice"><p>{tr('Cancellation fee', 'Phí hủy')}: {money(cancellation.cancellationFeeVnd)}</p><p>{tr('Eligible refund', 'Khoản có thể hoàn')}: {money(cancellation.refundDueVnd)}</p><p>{tr('Outstanding', 'Còn phải thu')}: {money(cancellation.outstandingVnd)}</p><small>{tr('Quotation only. No booking is cancelled or refunded.', 'Chỉ báo giá. Chưa hủy phòng hoặc hoàn tiền.')}</small></div>}
        <Link href="/reservations" onClick={close}>{tr('Manage reservations', 'Quản lý đặt phòng')} <Icon name="arrow-up-right" size={14}/></Link>
       </div>}
      </>}
     </div>}
     {directBusy && <p role="status" className="dgc-status">{tr('Loading…', 'Đang tải…')}</p>}
     {directError && <p role="alert" className="dgc-notice">{tr('Unable to retrieve the information. Please try again or use the website.', 'Không thể tải thông tin. Vui lòng thử lại hoặc sử dụng website.')}</p>}
    </>}
   </div>
   <footer className="dgc-footer">
    {view === 'chat' && <form className="dgc-compose" onSubmit={send}><label className="sr-only" htmlFor="dgc-message">{tr('Your message', 'Tin nhắn')}</label><textarea id="dgc-message" rows={2} value={input} placeholder={tr('How may I assist you?', 'Quý khách cần hỗ trợ gì?')} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
    e.preventDefault();
    e.currentTarget.form?.requestSubmit();
  } }}/>{busy ? <button type="button" className="dgc-send" onClick={() => void stop()} aria-label={tr('Stop', 'Dừng')}><span className="dgc-stop"/></button> : <button type="submit" className="dgc-send" disabled={!input.trim() || !base} aria-label={tr('Send message', 'Gửi tin nhắn')}><Icon name="arrow-up" size={21}/></button>}</form>}
    <p>{tr('AI answers may contain errors. Do not share private data. AI messages are sent to Groq.', 'AI có thể trả lời sai. Không chia sẻ dữ liệu riêng tư. Tin nhắn AI được gửi tới Groq.')} <Link href="/privacy-policy" onClick={close}>{tr('Privacy', 'Bảo mật')}</Link></p>
    <Link href="/experiences#contact" onClick={close} className="dgc-contact">{tr('Contact the hotel', 'Liên hệ khách sạn')} <Icon name="arrow-up-right" size={14}/></Link>
   </footer>
  </dialog>
  </>;
}

'use client';
import { ReservationSkeleton } from '@/components/skeleton';
import { BookingPayment } from '@/components/booking-payment';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons';
import { useI18n } from '@/components/language-provider';
import { PageIntro, Eyebrow } from '@/components/ui';
import { apiRequest } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-auth';
import { bookingStatus, getGuestAccess, saveGuestAccess, type BookingRecord, type BookingAccess } from '@/lib/live-data';
import { money, prettyDate } from '@/lib/data';
import { StayJournalCard, StayReview, ReviewStars, canWriteReview, reservationFilters, matchesReservationFilter, type ReservationFilter } from './stay-journal';
type CancellationQuote = { quoteKey: string; totalVnd: number; paidVnd: number; fulfilledVnd: number; cancellationFeeVnd: number; refundDueVnd: number; outstandingVnd: number; };
type BookingPage = { items: BookingRecord[]; nextCursor: string | null; };
type Feed = { status: ReservationFilter; token?: string; keys: BookingAccess[]; cursor: string | null; ownDone: boolean; guestIndex: number; };

export default function ReservationsPage() {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const [token, setToken] = useState<string | undefined>();
  const [statusFilter, setStatusFilter] = useState<ReservationFilter>('ALL');
  const filterRef = useRef<ReservationFilter>('ALL');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [access, setAccess] = useState<BookingAccess[]>([]);
  const [lookup, setLookup] = useState({ code: '', lookupToken: '' });
  const [selected, setSelected] = useState<BookingRecord | null>(null);
  const [dialog, setDialog] = useState<'cancel' | 'review' | null>(null);
  const [cancelQuote, setCancelQuote] = useState<CancellationQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [reason, setReason] = useState('');
  const [stars, setStars] = useState(5);
  const [busy, setBusy] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const feed = useRef<Feed>({ status: 'ALL', keys: [], cursor: null, ownDone: true, guestIndex: 0 });
  const fetching = useRef(false);
  const modalRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const lock = useRef(false);
  const generation = useRef(0);
  const lastToken = useRef<string | null | undefined>(null);
  const selectedCode = selected?.code;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const cancelClosed = Boolean(selected && (selected.canCancel === false || (selected.holdPolicy && selected.paymentPolicy && clock >= Date.parse(selected.paymentPolicy.checkInAt))));
  useEffect(() => {
    setCancelQuote(null);
    if (dialog !== 'cancel' || !selectedCode || cancelClosed) { setQuoteLoading(false); return; }
    let active = true;
    setQuoteLoading(true);
    const lookupToken = getGuestAccess().find(item => item.code === selectedCode)?.lookupToken;
    apiRequest<CancellationQuote>(`/bookings/${encodeURIComponent(selectedCode)}/cancel/quote`, { method: 'POST', token, body: lookupToken ? { lookupToken } : {}, notifications: 'errors' }).then(result => { if (active) setCancelQuote(result.data); }).catch(() => { /* shared toast */ }).finally(() => { if (active) setQuoteLoading(false); });
    return () => { active = false; };
  }, [dialog, selectedCode, cancelClosed, token, quoteVersion]);
  const closeDetails = () => {
    if (lock.current) return;
    setSelected(null);
    setDialog(null);
    setReason('');
  };
  useEffect(() => {
    if (!selectedCode) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const oldOverflow = document.body.style.overflow;
    const background = Array.from(document.querySelectorAll<HTMLElement>('header, #main-content, footer, .site-floating-actions'));
    const previousInert = background.map(element => element.inert);
    background.forEach(element => { element.inert = true; });
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!lock.current) {
          setSelected(null);
          setDialog(null);
          setReason('');
        }
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(modalRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]') ?? []).filter(element => element.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        modalRef.current?.focus();
      } else if (!modalRef.current?.contains(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = oldOverflow;
      background.forEach((element, index) => { element.inert = previousInert[index]!; });
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [selectedCode]);
  const fetchPage = useCallback(async (initial = false) => {
    if (fetching.current) return;
    const current = feed.current;
    if (current.ownDone && current.guestIndex >= current.keys.length) {
      setHasMore(false);
      if (initial) setLoading(false);
      return;
    }
    fetching.current = true;
    const run = generation.current;
    if (!initial) setMoreLoading(true);
    setMoreFailed(false);
    try {
      let items: BookingRecord[] = [];
      if (!current.ownDone && current.token) {
        const params = new URLSearchParams();
        if (current.cursor) params.set('cursor', current.cursor);
        if (current.status !== 'ALL') params.set('status', current.status);
        const query = params.toString();
        const { data } = await apiRequest<BookingPage>(`/me/bookings${query ? `?${query}` : ''}`, { token: current.token, notifications: 'none' });
        if (!Array.isArray(data.items) || (data.nextCursor !== null && typeof data.nextCursor !== 'string')) throw new Error('Invalid page response');
        items = data.items;
        current.cursor = data.nextCursor;
        current.ownDone = data.nextCursor === null;
      } else {
        // Saved guest lookups are also batched; do not fan out all saved keys on entry.
        const keys = current.keys.slice(current.guestIndex, current.guestIndex + 5);
        const guests = await Promise.allSettled(keys.map(key => apiRequest<BookingRecord>('/bookings/lookup', { method: 'POST', body: key, notifications: 'none' })));
        items = guests.flatMap(result => result.status === 'fulfilled' ? [result.value.data] : []);
        current.guestIndex += keys.length;
        if (run === generation.current && guests.some(result => result.status === 'rejected')) setFailed(true);
      }
      if (run !== generation.current) return;
      setBookings(old => [...new Map([...old, ...items].map(booking => [booking.code, booking])).values()]);
      setHasMore(!current.ownDone || current.guestIndex < current.keys.length);
    } catch {
      if (run !== generation.current) return;
      if (initial) setFailed(true);
      else setMoreFailed(true);
    } finally {
      if (run === generation.current) {
        fetching.current = false;
        setLoading(false);
        setMoreLoading(false);
      }
    }
  }, []);
  const reload = useCallback(async (currentToken = getCustomerToken(), keys = getGuestAccess()) => {
    generation.current++;
    fetching.current = false;
    feed.current = { status: filterRef.current, token: currentToken, keys, cursor: null, ownDone: !currentToken, guestIndex: 0 };
    setBookings([]);
    setFailed(false);
    setMoreFailed(false);
    setHasMore(false);
    setMoreLoading(false);
    setLoading(true);
    await fetchPage(true);
  }, [fetchPage]);
  useEffect(() => {
    lastToken.current = null;
    const sync = () => {
      const current = getCustomerToken();
      if (lastToken.current === current) return;
      lastToken.current = current;
      const keys = getGuestAccess();
      setToken(current);
      setAccess(keys);
      setSelected(null);
      setDialog(null);
      void reload(current, keys);
    };
    sync();
    window.addEventListener('dylan-storage', sync);
    window.addEventListener('storage', sync);
    return () => {
      generation.current++;
      fetching.current = false;
      window.removeEventListener('dylan-storage', sync);
      window.removeEventListener('storage', sync);
    };
  }, [reload]);
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !hasMore || loading || moreLoading || moreFailed || selectedCode || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void fetchPage();
    }, { rootMargin: '0px 0px 100px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loading, moreLoading, moreFailed, selectedCode, fetchPage, bookings.length]);
  const run = async (fn: () => Promise<void>) => {
    if (lock.current)
      return;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
    }
    catch { /* shared API toast */ }
    finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const lookupBooking = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      setLookingUp(true);
      try {
        const key = { code: lookup.code.trim().toUpperCase(), lookupToken: lookup.lookupToken.trim() };
        const { data } = await apiRequest<BookingRecord>('/bookings/lookup', { method: 'POST', body: key, notifications: 'errors' });
        saveGuestAccess(key);
        setAccess(getGuestAccess());
        setBookings(old => [data, ...old.filter(b => b.code !== data.code)]);
        setDialog(null);
        setSelected(data);
        setLookup({ code: '', lookupToken: '' });
      } finally { setLookingUp(false); }
    });
  };
  const refreshBooking = async (code: string) => {
    const run = generation.current;
    const key = getGuestAccess().find(item => item.code === code);
    const refreshed = key
      ? (await apiRequest<BookingRecord>('/bookings/lookup', { method: 'POST', body: key, notifications: 'errors' })).data
      : (await apiRequest<BookingRecord>(`/me/bookings/${encodeURIComponent(code)}`, { token: getCustomerToken() })).data;
    if (run !== generation.current) return;
    setBookings(old => old.map(item => item.code === code ? refreshed : item));
    setSelected(current => current?.code === code ? refreshed : current);
  };
  const mutate = (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !dialog || (dialog === 'review' && !canWriteReview(selected)) || (dialog === 'cancel' && (cancelClosed || !cancelQuote || quoteLoading)))
      return;
    void run(async () => {
      const lookupToken = access.find(a => a.code === selected.code)?.lookupToken;
      const body = { ...(dialog === 'cancel' ? { reason: reason.trim(), expectedQuoteKey: cancelQuote?.quoteKey } : { stars, comment: reason.trim() }), ...(lookupToken ? { lookupToken } : {}) };
      try { await apiRequest(`/bookings/${encodeURIComponent(selected.code)}/${dialog}`, { method: 'POST', body, token }); } catch (error) { if (dialog === 'cancel') { setCancelQuote(null); setQuoteVersion(n => n + 1); } throw error; }
      setDialog(null);
      setSelected(null);
      setReason('');
      try { await refreshBooking(selected.code); } catch { await reload(); }
    });
  };
  const changeFilter = (status: ReservationFilter) => {
    if (status === filterRef.current) return;
    filterRef.current = status;
    setStatusFilter(status);
    void reload();
  };
  const visibleBookings = bookings.filter(booking => matchesReservationFilter(booking, statusFilter));
  const openBooking = (booking: BookingRecord, writeReview = false) => {
    setReason('');
    setStars(5);
    setSelected(booking);
    setDialog(writeReview && canWriteReview(booking) ? 'review' : null);
  };
  const roomName = (b: BookingRecord) => locale === 'vi' ? b.roomType.nameVi : b.roomType.nameEn;
  return <>
    <PageIntro
      crumb={tr('MY RESERVATIONS', 'ĐẶT PHÒNG CỦA TÔI')}
      title={tr('Your time', 'Kỳ nghỉ')}
      italic={tr('with us.', 'của bạn.')}
      description={tr('View and manage your confirmed and past stays.', 'Xem và quản lý các kỳ nghỉ hiện tại và trước đây.')}
    />
    <section className="container-site reservation-journal pb-24">
      <aside className="reservation-lookup border border-line bg-paper p-6 md:p-8">
        <Eyebrow>
          {tr('FIND A RESERVATION', 'TRA CỨU ĐẶT PHÒNG')}
        </Eyebrow>
        <form onSubmit={lookupBooking} className="reservation-lookup-form grid gap-4 mt-5">
          <label>
            <span className="field-label">
              {tr('Booking reference', 'Mã đặt phòng')}
            </span>
            <input
              className="field-control"
              required
              placeholder={tr('Enter booking reference', 'Nhập mã đặt phòng')}
              value={lookup.code}
              onChange={e => setLookup(v => ({ ...v, code: e.target.value }))}
            />
          </label>
          <label>
            <span className="field-label">
              {tr('Private lookup key', 'Mã tra cứu riêng')}
            </span>
            <input
              type="password"
              className="field-control"
              minLength={32}
              required
              placeholder={tr('Enter your private lookup key', 'Nhập mã tra cứu riêng')}
              value={lookup.lookupToken}
              onChange={e => setLookup(v => ({ ...v, lookupToken: e.target.value }))}
            />
          </label>
          <button className="btn-primary" disabled={busy}>
            {lookingUp ? tr('Finding booking…', 'Đang tra cứu…') : tr('FIND BOOKING', 'TRA CỨU')}
          </button>
        </form>
        {lookingUp && <div className="mt-5"><ReservationSkeleton count={1} /></div>}
        {!token && <Link href="/account" className="line-link mt-6">
          {tr('Sign in to see your bookings', 'Đăng nhập để xem đặt phòng')}
        </Link>}
      </aside>
      <div className="reservation-journal-heading">
        <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
          <h2 className="font-display text-4xl">
            {tr('Your reservations', 'Đặt phòng của bạn')}
          </h2>
          <button className="btn-outline" onClick={() => void reload()}>
            {tr('Refresh', 'Tải lại')}
          </button>
        </div>
        <div className="reservation-filter" role="group" aria-label={tr('Filter reservations by status', 'Lọc đặt phòng theo trạng thái')}>
          {reservationFilters.map(status => <button
            key={status}
            type="button"
            aria-pressed={statusFilter === status}
            onClick={() => changeFilter(status)}
          >{status === 'ALL' ? tr('All', 'Tất cả') : bookingStatus(status, locale)}</button>)}
        </div>
      </div>
      <div className="reservation-journal-feed">
        {!loading && <p className="reservation-loaded-count" role="status">{tr(`${visibleBookings.length} reservations loaded`, `Đã tải ${visibleBookings.length} đặt phòng`)}</p>}
        {loading && <div className="reservation-timeline"><ReservationSkeleton /></div>}
        {failed && <p role="alert">
          {tr('Some reservations could not be loaded. Retry or use your private lookup key.', 'Không tải được một số đặt phòng. Thử lại hoặc dùng mã tra cứu riêng.')}
        </p>}
        {!loading && !visibleBookings.length && !failed && !hasMore && <div className="border border-line bg-paper p-7">
          <p>
            {statusFilter !== 'ALL' ? tr('No reservations with this status.', 'Không có đặt phòng ở trạng thái này.') : !token && !access.length ? tr('Sign in to view your account reservations, or use your private lookup key.', 'Đăng nhập để xem các đặt phòng trong tài khoản hoặc sử dụng mã tra cứu riêng.') : tr('No reservations found.', 'Chưa có đặt phòng.')}
          </p>
          {statusFilter !== 'ALL' ? <button type="button" className="btn-outline mt-5" onClick={() => changeFilter('ALL')}>{tr('View all reservations', 'Xem tất cả đặt phòng')}</button> : <>
            {!token && !access.length && <Link className="btn-outline mt-5 mr-3" href="/account">{tr('SIGN IN', 'ĐĂNG NHẬP')}</Link>}
            <Link className="btn-primary mt-5" href="/availability">{tr('BOOK A STAY', 'ĐẶT PHÒNG')}</Link>
          </>}
        </div>}
        {!loading && visibleBookings.length > 0 && <div className="reservation-timeline">
          {visibleBookings.map(booking => <StayJournalCard
            key={booking.code}
            booking={booking}
            locale={locale}
            onDetails={() => openBooking(booking)}
            onReview={() => openBooking(booking, true)}
          />)}
        </div>}
        {!loading && hasMore && <div ref={sentinel} className="reservation-load-more" aria-busy={moreLoading}>
          {moreLoading ? <><ReservationSkeleton count={1} /><p role="status" className="text-sm text-muted">{tr('Loading more reservations…', 'Đang tải thêm đặt phòng…')}</p></> : <button type="button" className="btn-outline" onClick={() => void fetchPage()}>{moreFailed ? tr('Retry loading more', 'Thử tải thêm lần nữa') : tr('Load more', 'Tải thêm')}</button>}
        </div>}
        {selected && createPortal(
          <div className="reservation-modal-overlay" onClick={event => { if (event.target === event.currentTarget) closeDetails(); }}>
            <section ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="reservation-modal-title" tabIndex={-1} className="reservation-modal">
              <div className="reservation-modal-header">
                <div className="min-w-0">
                  <Eyebrow>{selected.code}</Eyebrow>
                  <h2 id="reservation-modal-title" className="font-display text-3xl mt-2">{roomName(selected)}</h2>
                  <p className="text-sm text-muted mt-2">{prettyDate(selected.checkIn, locale)} – {prettyDate(selected.checkOut, locale)}</p>
                </div>
                <button ref={closeRef} type="button" className="reservation-modal-close" disabled={busy} onClick={closeDetails} aria-label={tr('Close', 'Đóng')}>
                  <Icon name="close" size={21} />
                </button>
              </div>
              <div className="reservation-modal-body">
                <div className="grid gap-3 my-6 text-sm">
                  {[
                    [tr('Booking status', 'Trạng thái'), bookingStatus(selected.status, locale)],
                    [tr('Amount due', 'Phải trả'), money(selected.dueVnd)],
                    [tr('Net paid', 'Đã thanh toán ròng'), money(selected.paidVnd)],
                    [tr('Balance', 'Còn phải trả'), money(selected.balanceVnd)],
                    [tr('Cancellation fee', 'Phí hủy'), money(selected.cancelFeeVnd)]
                  ].map(([k, v]) => <div className="flex justify-between" key={k}>
                    <span>
                      {k}
                    </span>
                    <strong>
                      {v}
                    </strong>
                  </div>)}
                </div>
                {selected.paymentPolicy && <div className="grid gap-2 border-t border-line py-4 text-sm">
                  <p>{tr('First-night room price', 'Giá phòng đêm đầu')}: {money(selected.paymentPolicy.firstNightAmountVnd)}</p>
                  {['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(selected.status) && selected.balanceVnd > 0 && <p>{selected.status === 'CHECKED_IN' || selected.paymentPolicy.balanceDue === 'CHECK_OUT' ? tr('Balance due at check-out', 'Số dư phải trả khi trả phòng') : tr('Balance due at check-in', 'Số dư phải trả khi nhận phòng')}: {money(selected.balanceVnd)}</p>}
                  <p>{tr('Free cancellation until', 'Hạn hủy miễn phí')}: {selected.paymentPolicy.cancellationDeadlineAt ? new Date(selected.paymentPolicy.cancellationDeadlineAt).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh' }) + ' (UTC+7)' : tr('Not available', 'Không áp dụng')}</p>
                  {selected.paymentPolicy.version === '1.0' && <p>{tr('Your original arrival conditions remain applicable. Contact reception to agree arrival before the original check-out.', 'Điều kiện đến đã chấp nhận ban đầu vẫn áp dụng. Liên hệ lễ tân để thỏa thuận giờ đến trước giờ trả phòng ban đầu.')}</p>}
                  {selected.arrivalContactRecorded && !selected.expectedArrivalAt && <p>{tr('Reception has recorded your contact. Please agree an arrival time.', 'Lễ tân đã ghi nhận liên hệ. Vui lòng thống nhất giờ đến.')}</p>}
                  {selected.lateArrivalLimitAt && <p>{selected.holdPolicy ? tr('Room held until', 'Giữ phòng đến') : tr('Latest agreed arrival must be before', 'Giờ đến thỏa thuận phải trước')}: {new Date(selected.lateArrivalLimitAt).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })} (UTC+7)</p>}
                  {!selected.holdPolicy && <p>{tr('Arrival deadline', 'Hạn nhận phòng')}: {selected.expectedArrivalAt || selected.noShowDeadlineAt ? new Date(Math.max(Date.parse(selected.expectedArrivalAt ?? '') || 0, Date.parse(selected.noShowDeadlineAt ?? '') || 0)).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh' }) + ' (UTC+7)' : '—'}</p>}
                  {selected.holdPolicy && selected.status === 'CONFIRMED' && <p>{tr('No-show is assessed after the guaranteed room hold ends. Online cancellation closes at scheduled check-in.', 'Không đến được xác nhận khi hết hạn giữ phòng. Hủy trực tuyến đóng từ giờ nhận phòng dự kiến.')}</p>}
                  <Link className="underline" href="/booking-policy">{tr('Booking policy', 'Chính sách đặt phòng')}</Link>
                </div>}
                <BookingPayment booking={selected} lookupToken={access.find(x => x.code === selected.code)?.lookupToken} onRefresh={async () => {
                  try {
                    await refreshBooking(selected.code);
                  } catch { /* shared client reports error */ }
                }} />
                <div className="flex gap-3 flex-wrap">
                  {['PENDING', 'CONFIRMED'].includes(selected.status) && <button className="btn-outline disabled:opacity-50 disabled:cursor-not-allowed" disabled={cancelClosed} onClick={() => {
                    if (cancelClosed) return;
                    setReason('');
                    setCancelQuote(null);
                    setDialog('cancel');
                  }}>
                    {tr('Cancel reservation', 'Hủy đặt phòng')}
                  </button>}
                  {['PENDING', 'CONFIRMED'].includes(selected.status) && cancelClosed && <p className="body-copy" role="status">{tr('Online cancellation has closed. Contact reception for assistance.', 'Đã hết thời hạn hủy trực tuyến. Vui lòng liên hệ lễ tân để được hỗ trợ.')}</p>}
                  {canWriteReview(selected) && dialog !== 'review' && <button className="btn-primary" onClick={() => {
                    setReason('');
                    setStars(5);
                    setDialog('review');
                  }}>
                    {tr('Write a review', 'Viết đánh giá')}
                  </button>}
                </div>
                {selected.status === 'CHECKED_OUT' && dialog !== 'review' && <StayReview booking={selected} locale={locale} />}
                {dialog && <form className="mt-6 grid gap-4" onSubmit={mutate}>
                  {dialog === 'cancel' ? <p className="body-copy">
                    {tr('The server confirms the final cancellation charge. Refunds require staff approval.', 'Máy chủ xác nhận phí hủy cuối cùng. Hoàn tiền cần nhân viên có thẩm quyền duyệt.')}
                    {quoteLoading ? <span className="block mt-2" role="status">{tr('Checking cancellation terms…', 'Đang kiểm tra điều kiện hủy…')}</span> : cancelQuote ? <span className="block mt-2">
                      <span className="block">{tr('Net received', 'Đã thu ròng')}: {money(cancelQuote.paidVnd)}</span>
                      <span className="block">{tr('Fulfilled services', 'Dịch vụ đã cung cấp')}: {money(cancelQuote.fulfilledVnd)}</span>
                      <span className="block">{tr('Cancellation fee', 'Phí hủy')}: {money(cancelQuote.cancellationFeeVnd)}</span>
                      <span className="block">{tr('Refund due', 'Khoản cần hoàn')}: {money(cancelQuote.refundDueVnd)}</span>
                      {cancelQuote.outstandingVnd > 0 && <span className="block">{tr('Outstanding after cancellation', 'Còn phải thu sau hủy')}: {money(cancelQuote.outstandingVnd)}</span>}
                    </span> : !cancelClosed && <button type="button" className="btn-outline mt-2" onClick={() => setQuoteVersion(n => n + 1)}>{tr('Retry quote', 'Lấy lại báo giá')}</button>}

                  </p> : <fieldset>
                    <legend className="field-label">{tr('Your rating', 'Điểm đánh giá của bạn')}</legend>
                    <ReviewStars value={stars} locale={locale} onChange={setStars} />
                  </fieldset>}
                  <label>
                    <span className="field-label">
                      {dialog === 'cancel' ? tr('Reason', 'Lý do') : tr('Review', 'Đánh giá')}
                    </span>
                    <textarea
                      className="field-control min-h-24"
                      placeholder={dialog === 'cancel' ? tr('Enter your reason for cancellation', 'Nhập lý do hủy đặt phòng') : tr('Share your experience at the hotel', 'Chia sẻ trải nghiệm lưu trú của bạn')}
                      required
                      minLength={dialog === 'cancel' ? 3 : 10}
                      maxLength={dialog === 'cancel' ? 300 : 2000}
                      value={reason}
                      onChange={e => setReason(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy || (dialog === 'cancel' && (cancelClosed || !cancelQuote || quoteLoading))}
                    className="btn-primary"
                  >
                    {busy ? tr('Processing…', 'Đang xử lý…') : dialog === 'review' ? tr('Submit review', 'Gửi đánh giá') : tr('Confirm', 'Xác nhận')}
                  </button>
                </form>}
              </div>
            </section>
          </div>,
          document.body,
        )}
      </div>
    </section>
  </>;
}

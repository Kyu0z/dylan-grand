'use client';
import { BookingSkeleton, RateSkeleton, ServiceSkeleton, LoadingRegion, Skeleton, PriceSkeleton } from '@/components/skeleton';
import { redirectToPayment } from '@/lib/payment-return';
import { BookingPayment } from '@/components/booking-payment';
import { RatePolicyDetails } from '@/components/rate-policy-details';
import { Icon } from '@/components/icons';
import { useI18n } from '@/components/language-provider';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { money, prettyDate, photos } from '@/lib/data';
import { getStay, type Stay } from '@/lib/storage';
import { getCustomerAccount, getCustomerToken } from '@/lib/customer-auth';
import { apiRequest, ApiError } from '@/lib/api-client';
import { useRooms, useLiveData, saveGuestAccess, type BookingRecord, type Quote, type Service, type RatePolicy } from '@/lib/live-data';
import { Photo, PageIntro, Eyebrow, Arrow } from '@/components/ui';
const paymentOptions = [
  { id: 'VNBANK', en: 'Domestic ATM / Banking', vi: 'ATM / ngân hàng nội địa' },
  { id: 'INTCARD', en: 'International cards', vi: 'Thẻ quốc tế' },
] as const;
type PaymentChannel = typeof paymentOptions[number]['id'];

export default function BookingPage() {
  const { locale, t } = useI18n();
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const [stay, setStay] = useState<Stay | null>(null);
  const [stage, setStage] = useState(0);
  const [rate, setRate] = useState('FLEXIBLE');
  const [promo, setPromo] = useState('');
  const [extras, setExtras] = useState<Record<string, number>>({});
  const [guest, setGuest] = useState({ guestName: '', guestEmail: '', guestPhone: '', specialRequests: '' });
  const [paymentChoice, setPaymentChoice] = useState<'DEPOSIT' | 'FULL'>('DEPOSIT');
  const [preferredPaymentChannel, setPaymentChannel] = useState<PaymentChannel>('VNBANK');
  const [accepted, setAccepted] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [result, setResult] = useState<BookingRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const request = useRef<{
    key: string;
    id: string;
  } | null>(null);
  const catalog = useRooms();
  const services = useLiveData<Service[]>('/services');
  const plans = useLiveData<RatePolicy[]>('/rate-plans');
  const methods = useLiveData<{
    methods: string[];
    provider?: string;
    environment?: string;
  }>('/payments/methods');
  const availablePaymentOptions = paymentOptions.filter(option => methods.data?.methods.includes(option.id));
  const paymentChannel = availablePaymentOptions.find(option => option.id === preferredPaymentChannel)?.id
    ?? availablePaymentOptions[0]?.id;
  // Next.js navigates between routes, not between steps of this same form.
  // Run after the DOM update, even on entry from a scrolled room detail.
  const ready = Boolean(stay && !catalog.loading);
  const showingResult = Boolean(result);
  useLayoutEffect(() => {
    if (ready) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [stage, ready, showingResult]);
  useEffect(() => {
    const s = getStay();
    setStay({ ...s, count: 1 });
    const account = getCustomerAccount();
    if (account)
      setGuest(old => ({ ...old, guestName: account.name, guestEmail: account.email, guestPhone: account.phone }));
  }, []);
  const room = catalog.rooms.find(r => r.id === stay?.room);
  const payload = () => ({
    checkIn: stay!.checkin,
    checkOut: stay!.checkout,
    roomTypeCode: stay!.room,
    adults: stay!.adults,
    children: stay!.children,
    ratePlan: rate,
    ...(promo.trim() ? { promotionCode: promo.trim().toUpperCase() } : {}),
    extras: Object.entries(extras).filter(([, q]) => q > 0).map(([serviceCode, quantity]) => ({ serviceCode, quantity }))
  });
  const getQuote = async () => {
    const { data } = await apiRequest<Quote>('/bookings/quote', { method: 'POST', body: payload(), notifications: 'errors' });
    setQuote(data);
    setPaymentChoice(rate === 'NON_REFUNDABLE' || data.paymentPolicy.requiredDepositVnd <= 0 || data.paymentPolicy.requiredDepositVnd === data.totalVnd ? 'FULL' : 'DEPOSIT');
    setAccepted(false);
    setStage(3);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current || !stay || !room)
      return;
    lock.current = true;
    setBusy(true);
    try {
      if (stage === 2) {
        await getQuote();
        return;
      }
      if (stage !== 3) {
        setStage(s => s + 1);
        return;
      }
      if (!quote || quote.paymentPolicy.version !== '1.3' || !accepted || !paymentChannel)
        return;
      const body = {
        ...payload(),
        ...Object.fromEntries(Object.entries(guest).map(([k, v]) => [k, v.trim()])),
        guaranteeMode: 'HOLD', paymentChoice: rate === 'NON_REFUNDABLE' ? 'FULL' : paymentChoice, paymentChannel, policyVersion: quote.paymentPolicy.version, acceptedLocale: locale,
        acceptedTerms: true, acceptedHoldPolicy: true,
        expectedTotalVnd: quote.totalVnd, expectedRateKey: quote.rateKey
      };
      const token = getCustomerToken();
      const bytes = new TextEncoder().encode(JSON.stringify([token ?? null, body]));
      const key = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(n => n.toString(16).padStart(2, '0')).join('');
      if (request.current?.key !== key) {
        let saved: string | null = null;
        try {
          saved = sessionStorage.getItem(`dgh-pending-booking-${key}`);
        }
        catch { }
        const id = saved || crypto.randomUUID();
        request.current = { key, id };
        try {
          sessionStorage.setItem(`dgh-pending-booking-${key}`, id);
        }
        catch { }
      }
      const { data } = await apiRequest<BookingRecord>('/bookings', { method: 'POST', body: { ...body, clientRequestId: request.current.id }, token });
      if (data.lookupToken && !token)
        saveGuestAccess({ code: data.code, lookupToken: data.lookupToken });
      try {
        sessionStorage.removeItem(`dgh-pending-booking-${key}`);
      }
      catch { }
      setUncertain(false);
      setResult(data);
      if (data.paymentOrder?.provider === 'VNPAY' && data.status === 'PENDING') {
        try {
          const started = await apiRequest<{
            paymentUrl: string | null;
          }>(`/payments/${encodeURIComponent(data.code)}/start`, { method: 'POST', body: { lookupToken: data.lookupToken }, token, notifications: 'errors' });
          if (started.data.paymentUrl)
            redirectToPayment(started.data.paymentUrl, data.code, data.paymentOrder.id);
        }
        catch { /* existing hold is recoverable from My Reservations */ }
      }
    }
    catch (error) {
      if (stage === 3) {
        if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) {
          setUncertain(true);
        }
        else {
          setUncertain(false);
          if (error instanceof ApiError && error.status === 409) {
            setQuote(null);
            setAccepted(false);
            setStage(2);
          }
        }
      }
    }
    finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (!stay || catalog.loading)
    return <BookingSkeleton />;
  if (catalog.failed || !room)
    return <main className="container-site py-24">
      <p>
        {tr('Room unavailable. Please select an available room.', 'Hạng phòng không khả dụng. Vui lòng chọn lại phòng.')}
      </p>
      <Link className="btn-outline mt-5" href="/availability">
        {tr('Check availability', 'Kiểm tra phòng trống')}
      </Link>
    </main>;
  const stepNames = [tr('Your rate', 'Gói giá'), tr('Personalise', 'Dịch vụ'), tr('Guest details', 'Thông tin khách'), tr('Review & confirm', 'Kiểm tra và xác nhận')];
  const updateGuest = (key: keyof typeof guest, value: string) => setGuest(old => ({ ...old, [key]: value }));
  return <>
    <PageIntro crumb={tr('YOUR RESERVATION', 'ĐẶT PHÒNG')} title={t('Make yourself')} italic={t('at home.')} description={tr('Arrange your stay with confidence.', 'Sắp xếp kỳ nghỉ của bạn.')} />
    <section className="container-site pb-24 grid gap-10 lg:grid-cols-[minmax(0,1fr)_370px]">
      <div>
        {result ? <div className="border border-line bg-paper p-8 py-16 text-center">
          <Eyebrow>
            {result.status === 'CONFIRMED' ? tr('RESERVATION CONFIRMED', 'ĐẶT PHÒNG ĐÃ XÁC NHẬN') : tr('RESERVATION STATUS', 'TRẠNG THÁI ĐẶT PHÒNG') + ' · ' + result.status}
          </Eyebrow>
          <h2 className="display mt-6 text-5xl">
            {result.code}
          </h2>
          <p className="body-copy mt-5">
            {tr('Net paid', 'Đã thanh toán')}: {money(result.paidVnd)} · {tr('Balance', 'Còn lại')}: {money(result.balanceVnd)}
          </p>
          <p className="mt-4">
            {money(result.totalVnd)}
          </p>
          <BookingPayment booking={result} lookupToken={result.lookupToken} onRefresh={async () => {
            try {
              const { data } = await apiRequest<BookingRecord>('/bookings/lookup', { method: 'POST', body: { code: result.code, lookupToken: result.lookupToken }, notifications: 'errors' });
              setResult({ ...data, lookupToken: result.lookupToken });
            }
            catch { /* API client reports error */ }
          }} />
          {result.lookupToken && <div className="mt-5 text-left">
            <p className="field-label">
              {tr('Private lookup key – save securely', 'Mã tra cứu riêng – lưu an toàn')}
            </p>
            <input readOnly className="field-control" value={result.lookupToken} onFocus={e => e.currentTarget.select()} />
            <p className="body-copy">
              {tr('This key gives access to your booking. Do not share it.', 'Mã này cấp quyền truy cập đặt phòng. Không chia sẻ.')}
            </p>
          </div>}
          <Link href="/reservations" className="btn-primary mt-8">
            {tr('VIEW RESERVATION', 'XEM ĐẶT PHÒNG')}
            <Arrow />
          </Link>
        </div> : <form onSubmit={submit}>
          <div className="mb-10 grid grid-cols-4 gap-2 border-b border-line pb-6">
            {stepNames.map((s, i) => <div className={`border-t-2 pt-3 ${i <= stage ? 'border-gold' : 'border-line'}`} key={s}>
              <small>0{i + 1}</small>
              <p className="text-xs">
                {s}
              </p>
            </div>)}
          </div>
          {stage === 0 && <>
            <Eyebrow>
              {tr('01 / YOUR RATE', '01 / GÓI GIÁ')}
            </Eyebrow>
            <h2 className="font-display mt-5 text-5xl">
              {tr('Choose your rate.', 'Chọn gói giá.')}
            </h2>
            <div className="mt-7 grid gap-4">
              {plans.failed && <button type="button" className="btn-outline" onClick={plans.reload}>{tr('Retry loading rate plans', 'Tải lại gói giá')}</button>}
              {plans.loading && <RateSkeleton />}
              {(plans.data ?? []).map(p => (<div key={p.code} className={`booking-rate-card ${rate === p.code ? 'is-selected' : ''}`}>
                <label className="booking-rate-heading">
                  <input type="radio" name="rate" value={p.code} checked={rate === p.code} onChange={() => setRate(p.code)} className="accent-gold" />
                  <span className="min-w-0">
                    <strong className="font-display text-3xl">
                      {p.code === 'FLEXIBLE' ? tr('Flexible', 'Linh hoạt') : tr('Non-refundable', 'Không hoàn tiền')}
                    </strong>
                    <span className="block mt-1 text-sm text-muted">
                      {p.code === 'FLEXIBLE' ? tr('First-night deposit or full payment', 'Cọc đêm đầu hoặc thanh toán toàn bộ') : tr('Full prepayment required', 'Bắt buộc thanh toán toàn bộ')}
                    </span>
                  </span>
                  {rate === p.code && <Icon name="check" size={20} className="shrink-0 text-forest" />}
                </label>
                <RatePolicyDetails policy={p} />
              </div>))}
            </div>
          </>}
          {stage === 1 && <>
            <Eyebrow>
              {tr('02 / PERSONALISE YOUR STAY', '02 / DỊCH VỤ')}
            </Eyebrow>
            <h2 className="font-display mt-5 text-5xl">
              {tr('A little extra.', 'Thêm trải nghiệm.')}
            </h2>
            {services.loading ? <ServiceSkeleton editorial /> : services.failed ? <button type="button" className="btn-outline" onClick={services.reload}>
              {tr('Retry loading services', 'Tải lại dịch vụ')}
            </button> : <div className="mt-6 grid gap-4">
              {(services.data ?? []).map((s, index) => {
                const name = (locale === 'vi' ? s.nameVi : null) || s.name;
                const subtitle = (locale === 'vi' ? s.eyebrowVi?.trim() || s.eyebrowEn?.trim() : s.eyebrowEn?.trim() || s.eyebrowVi?.trim());
                const description = (locale === 'vi' ? s.descriptionVi?.trim() || s.descriptionEn?.trim() : s.descriptionEn?.trim() || s.descriptionVi?.trim());
                const unit = (locale === 'vi' ? s.unitVi : null) || s.unit;
                const quantity = extras[s.code] ?? 0;
                const setQuantity = (value: number) => setExtras(current => ({
                  ...current,
                  [s.code]: Number.isFinite(value) ? Math.max(0, Math.min(30, Math.trunc(value))) : 0,
                }));
                return (<article key={s.code} className="min-w-0 border border-line bg-paper p-4 sm:p-6">
                  <Eyebrow>{String(index + 1).padStart(2, '0')}{subtitle && ` / ${subtitle}`}</Eyebrow>
                  <h3 className="font-display mt-2 break-words text-2xl leading-tight sm:text-3xl">{name}</h3>
                  {description && <p className="body-copy mt-2 whitespace-pre-line break-words">{description}</p>}
                  <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-4">
                    <div className="min-w-0 flex-1 basis-36">
                      <strong className="block text-base">{money(s.priceVnd)}</strong>
                      <span className="mt-1 block break-words text-xs text-muted">{unit}</span>
                    </div>
                    <div className="shrink-0">
                      <span className="field-label">{tr('QUANTITY', 'SỐ LƯỢNG')}</span>
                      <div className="booking-quantity-stepper">
                        <button type="button" disabled={quantity === 0} onClick={() => setQuantity(quantity - 1)} aria-label={`${tr('Decrease quantity', 'Giảm số lượng')}: ${name}`}><Icon name="minus" size={17} /></button>
                        <input type="number" inputMode="numeric" min={0} max={30} step={1} aria-label={`${tr('Quantity', 'Số lượng')}: ${name}`} value={quantity} onChange={e => setQuantity(Number(e.target.value))} />
                        <button type="button" disabled={quantity === 30} onClick={() => setQuantity(quantity + 1)} aria-label={`${tr('Increase quantity', 'Tăng số lượng')}: ${name}`}><Icon name="plus" size={17} /></button>
                      </div>
                    </div>
                  </div>
                  {quantity > 0 && <p className="mt-3 text-right text-sm"><span className="text-muted">{tr('Subtotal', 'Thành tiền')}: </span><strong>{money(quantity * s.priceVnd)}</strong></p>}
                </article>);
              })}
            </div>}
            <label className="block mt-7">
              <span className="field-label">
                {tr('PROMOTION CODE (OPTIONAL)', 'MÃ ƯU ĐÃI (TÙY CHỌN)')}
              </span>
              <input className="field-control" maxLength={32} placeholder={tr('Enter promotion code', 'Nhập mã ưu đãi')} value={promo} onChange={e => setPromo(e.target.value)} />
            </label>
          </>}
          {stage === 2 && <>
            <Eyebrow>
              {tr('03 / GUEST DETAILS', '03 / THÔNG TIN KHÁCH')}
            </Eyebrow>
            <h2 className="font-display mt-5 text-5xl">
              {tr('Who is joining us?', 'Ai sẽ lưu trú?')}
            </h2>
            <div className="mt-7 grid gap-5 md:grid-cols-2">
              {([['guestName', tr('FULL NAME', 'HỌ VÀ TÊN'), 'text', 120], ['guestEmail', tr('EMAIL', 'EMAIL'), 'email', 180], ['guestPhone', tr('PHONE', 'ĐIỆN THOẠI'), 'tel', 32]] as const).map(([key, label, type, max]) => <label key={key}>
                <span className="field-label">
                  {label}
                </span>
                <input className="field-control" type={type} placeholder={key === 'guestName' ? tr('Enter your full name', 'Nhập họ và tên') : key === 'guestEmail' ? 'name@example.com' : tr('Enter phone number', 'Nhập số điện thoại')} maxLength={max} required={key !== 'guestPhone'} value={guest[key]} onChange={e => updateGuest(key, e.target.value)} />
              </label>)}
              <label className="md:col-span-2">
                <span className="field-label">
                  {tr('SPECIAL REQUESTS', 'YÊU CẦU ĐẶC BIỆT')}
                </span>
                <textarea className="field-control min-h-24" maxLength={500} placeholder={tr('e.g. A quiet room or dietary requirements', 'VD: Phòng yên tĩnh hoặc yêu cầu ăn uống')} value={guest.specialRequests} onChange={e => updateGuest('specialRequests', e.target.value)} />
              </label>
            </div>
          </>}
          {stage === 3 && quote && <>
            <Eyebrow>
              {tr('04 / REVIEW YOUR STAY', '04 / KIỂM TRA ĐẶT PHÒNG')}
            </Eyebrow>
            <h2 className="font-display mt-5 text-5xl">
              {tr('Almost there.', 'Sắp hoàn tất.')}
            </h2>
            <div className="my-7 border border-line bg-paper p-6 grid gap-4 text-sm">
              <strong>
                {guest.guestName}
              </strong>
              <span>
                {guest.guestEmail}
              </span>
              <span>
                {room.name}
              </span>
              <span>
                {rate === 'FLEXIBLE' ? tr('Flexible', 'Linh hoạt') : tr('Non-refundable', 'Không hoàn tiền')}
              </span>
              <span>
                {rate === 'FLEXIBLE' ? tr('First-night deposit or full payment', 'Cọc đêm đầu hoặc thanh toán toàn bộ') : tr('Full prepayment required', 'Bắt buộc thanh toán toàn bộ')}
              </span>
              <div className="border-t border-line pt-4">
                <h3 className="font-display text-2xl mb-3">{tr('Rate conditions', 'Điều kiện gói giá')}</h3>
                <RatePolicyDetails policy={quote.ratePolicy} paymentPolicy={quote.paymentPolicy} />
                {quote.paymentPolicy.cancellationDeadlineAt && Date.parse(quote.paymentPolicy.cancellationDeadlineAt) < Date.now() && (<p className="mt-3 text-sm text-muted" role="note">{tr('The free cancellation window has already passed for your selected dates.', 'Kỳ lưu trú đã chọn đã qua thời hạn hủy miễn phí.')}</p>)}
              </div>
              <section className="min-w-0 border-t border-line pt-4" aria-labelledby="nightly-rate-heading">
                <h3 id="nightly-rate-heading" className="font-display text-2xl">{tr('Nightly rate breakdown', 'Chi tiết giá đặt phòng')}</h3>
                <p className="mt-2 text-sm text-muted">
                  {quote.nights} {locale === 'vi' ? 'đêm' : quote.nights === 1 ? 'night' : 'nights'} · {prettyDate(stay.checkin, locale)} — {prettyDate(stay.checkout, locale)}
                </p>
                <table className="mt-4 w-full table-fixed text-sm">
                  <thead className="border-b border-line text-muted">
                    <tr>
                      <th scope="col" className="py-3 pr-2 text-left font-medium">{tr('Stay date', 'Ngày lưu trú')}</th>
                      <th scope="col" className="py-3 text-right font-medium">{tr('Nightly rate', 'Giá mỗi đêm')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quote.rateLines.map(line => <tr key={line.date} className="border-b border-line">
                      <td className="py-3 pr-2">{prettyDate(line.date, locale)}</td>
                      <td className="py-3 text-right tabular-nums break-words">{money(line.amountVnd)}</td>
                    </tr>)}
                  </tbody>
                </table>
                <dl className="mt-4 grid gap-3 text-sm">
                  <div className="flex justify-between gap-3"><dt>{tr('Room subtotal', 'Tổng tiền phòng')}</dt><dd className="text-right font-semibold tabular-nums">{money(quote.roomTotalVnd)}</dd></div>
                  <div className="flex justify-between gap-3"><dt>{tr('Promotion discount', 'Giảm giá ưu đãi')}</dt><dd className="text-right tabular-nums">{money(quote.discountVnd > 0 ? -quote.discountVnd : 0)}</dd></div>
                  <div className="flex justify-between gap-3"><dt>{tr('Extra services', 'Dịch vụ bổ sung')}</dt><dd className="text-right tabular-nums">{money(quote.extraTotalVnd)}</dd></div>
                  <div className="flex flex-wrap items-baseline justify-between gap-3 border-t border-line pt-4"><dt className="font-semibold">{tr('Reservation total', 'Tổng tiền đặt phòng')}</dt><dd className="text-right text-lg font-semibold tabular-nums">{money(quote.totalVnd)}</dd></div>
                </dl>
              </section>
            </div>
            <div className="my-6 grid gap-3 border border-line bg-paper p-5">
              <h3 className="font-display text-2xl">{tr('Payment', 'Thanh toán')}</h3>
              {methods.data?.provider === 'MOCK' && <p className="eyebrow">MOCK · {tr('TEST ONLY — no real money', 'CHỈ KIỂM THỬ — không dùng tiền thật')}</p>}
              {rate === 'FLEXIBLE' && quote.paymentPolicy.requiredDepositVnd > 0 && quote.paymentPolicy.requiredDepositVnd < quote.totalVnd && <label className="flex flex-wrap items-center gap-3 border border-line p-4"><input type="radio" name="paymentChoice" checked={paymentChoice === 'DEPOSIT'} onChange={() => setPaymentChoice('DEPOSIT')} />{tr('First-night deposit', 'Cọc đêm đầu')} <strong className="ml-auto">{money(quote.paymentPolicy.requiredDepositVnd)}</strong></label>}
              <label className="flex flex-wrap items-center gap-3 border border-line p-4"><input type="radio" name="paymentChoice" checked={paymentChoice === 'FULL'} onChange={() => setPaymentChoice('FULL')} />{tr('Pay in full', 'Thanh toán toàn bộ')} <strong className="ml-auto">{money(quote.totalVnd)}</strong></label>
              {quote.paymentPolicy.version !== '1.3' && <p role="alert">{tr('Booking terms are being updated. Refresh before continuing.', 'Điều khoản đặt phòng đang được cập nhật. Vui lòng tải lại trước khi tiếp tục.')}</p>}
              <p>{tr('Pay now', 'Thanh toán ngay')}: <strong>{money(paymentChoice === 'FULL' ? quote.totalVnd : quote.paymentPolicy.requiredDepositVnd)}</strong></p>
              <p>{quote.paymentPolicy.balanceDue === 'CHECK_OUT' ? tr('Due at check-out', 'Còn lại khi trả phòng') : tr('Due at check-in', 'Còn lại khi nhận phòng')}: {money(paymentChoice === 'FULL' ? 0 : quote.totalVnd - quote.paymentPolicy.requiredDepositVnd)}</p>
              <p className="text-sm">{paymentChoice === 'FULL' || rate === 'NON_REFUNDABLE' ? tr('The room is guaranteed until scheduled check-out. If you do not arrive, the paid room charge is retained.', 'Phòng được giữ đến giờ trả phòng dự kiến. Nếu không đến, tiền phòng đã thanh toán được giữ lại.') : tr('The first-night deposit guarantees the room for up to 24 hours from scheduled check-in, no later than scheduled check-out. If you do not arrive, the deposit is retained.', 'Cọc đêm đầu giữ phòng tối đa 24 giờ kể từ giờ nhận phòng dự kiến, không quá giờ trả phòng. Nếu không đến, tiền cọc được giữ lại.')}</p>
              <fieldset className="grid gap-2"><legend className="field-label">{tr('Payment method', 'Phương thức thanh toán')}</legend>
                {availablePaymentOptions.map(({ id, en, vi }) => <label key={id} className="flex items-center gap-3 border border-line p-4"><input type="radio" name="paymentChannel" checked={paymentChannel === id} onChange={() => setPaymentChannel(id)} />{tr(en, vi)}</label>)}
              </fieldset>
              {methods.loading && <LoadingRegion className="grid gap-3">{[0, 1].map(i => <div key={i} className="flex items-center gap-3 border border-line p-4"><Skeleton className="h-4 w-4 rounded-full" /><Skeleton className="h-4 w-1/2" /></div>)}</LoadingRegion>}
              {methods.failed && <p role="alert">{tr('Unable to load payment methods. Please retry.', 'Không thể tải phương thức thanh toán. Vui lòng thử lại.')}</p>}
              {!methods.loading && !methods.failed && !availablePaymentOptions.length && <p role="status">{tr('Online payment is not configured yet.', 'Chưa cấu hình thanh toán trực tuyến.')}</p>}
            </div>
            <label className="flex gap-3 text-sm">
              <input type="checkbox" required checked={accepted} onChange={e => setAccepted(e.target.checked)} className="accent-gold" />
              <span>{tr('I agree to the ', 'Tôi đồng ý với ')}<Link className="underline" href="/terms-and-conditions" target="_blank">{tr('Terms & Conditions', 'Điều khoản và điều kiện')}</Link>{tr(' and ', ' và ')}<Link className="underline" href="/booking-policy" target="_blank">{tr('Booking & Cancellation Policy', 'Chính sách đặt phòng và hủy phòng')}</Link>.</span>
            </label>
            {uncertain && <p role="alert" className="mt-4">
              {tr('The request may have reached the server. Retry this same reservation without changing its details.', 'Yêu cầu có thể đã tới máy chủ. Hãy thử lại đúng đặt phòng này, không thay đổi thông tin.')}
            </p>}
          </>}
          <div className="mt-10 flex justify-between gap-4 border-t border-line pt-7">
            {stage > 0 ? <button type="button" disabled={busy || uncertain} className="btn-outline" onClick={() => {
              setStage(s => s - 1);
              setQuote(null);
              setAccepted(false);
            }}>
              {tr('PREVIOUS', 'QUAY LẠI')}
            </button> : <Link className="btn-outline" href="/availability?stay=1">
              {tr('BACK TO ROOMS', 'QUAY LẠI PHÒNG')}
            </Link>}
            <button className="btn-primary" type="submit" disabled={busy || (stage === 0 && !plans.data?.some(p => p.code === rate)) || (stage === 3 && (!accepted || !paymentChannel || quote?.paymentPolicy.version !== '1.3'))}>
              {busy ? tr('PROCESSING…', 'ĐANG XỬ LÝ…') : stage === 3 ? tr('CONTINUE TO PAYMENT', 'TIẾP TỤC THANH TOÁN') : stage === 2 ? tr('GET QUOTE', 'LẤY BÁO GIÁ') : tr('CONTINUE', 'TIẾP TỤC')}
              <Arrow />
            </button>
          </div>
          {methods.failed && <button type="button" className="btn-outline mt-3" onClick={methods.reload}>
            {tr('Retry loading payment methods', 'Tải lại phương thức thanh toán')}
          </button>}
        </form>}
      </div>
      <aside className="self-start border border-line bg-paper lg:sticky lg:top-32">
        <Photo src={room.images[0] || photos.interior} alt={room.name} className="aspect-[16/10]" />
        <div className="p-6">
          <Eyebrow>
            {tr('YOUR RESERVATION', 'ĐẶT PHÒNG CỦA BẠN')}
          </Eyebrow>
          <h3 className="font-display text-4xl mt-3">
            {room.name}
          </h3>
          <p className="body-copy mt-4">{prettyDate(stay.checkin, locale)} — {prettyDate(stay.checkout, locale)}</p>
          <p className="body-copy">{stay.adults} {tr('adults', 'người lớn')} · {stay.children} {tr('children', 'trẻ em')} · 1 {tr('room', 'phòng')}</p>
          {(result || quote) && <div className="mt-6 grid gap-3 border-t border-line pt-4 text-sm">
            {[
              [tr('Accommodation', 'Tiền phòng'), (result || quote)!.roomTotalVnd],
              [tr('Promotion discount', 'Giảm giá'), -(result || quote)!.discountVnd],
              [tr('Extras', 'Dịch vụ'), (result || quote)!.extraTotalVnd],
              [tr('Total', 'Tổng'), (result || quote)!.totalVnd]
            ].map(([label, v]) => <div className="flex justify-between" key={label}>
              <span>
                {label}
              </span>
              <strong>
                {money(Number(v))}
              </strong>
            </div>)}
          </div>}
          {busy && stage === 2 && !quote && !result && <PriceSkeleton />}
          {!quote && !result && !(busy && stage === 2) && <p className="body-copy mt-5">
            {tr('Final rates and availability will be calculated by the server before confirmation.', 'Máy chủ sẽ tính giá cuối cùng và kiểm tra phòng trống trước khi xác nhận.')}
          </p>}
        </div>
      </aside>
    </section>
  </>;
}

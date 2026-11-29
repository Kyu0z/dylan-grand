'use client';
import { redirectToPayment } from '@/lib/payment-return';
import { BookingPayment } from '@/components/booking-payment';
import { useI18n } from '@/components/language-provider';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { money, prettyDate, photos } from '@/lib/data';
import { getStay, type Stay } from '@/lib/storage';
import { getCustomerAccount, getCustomerToken } from '@/lib/customer-auth';
import { apiRequest, ApiError } from '@/lib/api-client';
import { useRooms, useLiveData, saveGuestAccess, type BookingRecord, type Quote, type Service, type RatePolicy } from '@/lib/live-data';
import { Photo, PageIntro, Eyebrow, Arrow } from '@/components/ui';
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
  const [paymentChannel, setPaymentChannel] = useState('VNPAYQR');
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
  const fee = (rule: string) => rule === 'FULL' ? tr('full room charge', 'toàn bộ tiền phòng') : rule === 'FIRST_NIGHT' ? tr('up to the first night', 'tối đa tiền đêm đầu') : tr('no fee', 'không tính phí');
  const policyDescription = (p: RatePolicy) => `${tr('Room discount', 'Giảm giá phòng')}: ${p.discountPercent}%. ${p.freeCancellationHours == null ? tr('No free cancellation window.', 'Không có thời hạn miễn phí hủy.') : tr(`Free cancellation before ${p.freeCancellationHours} hours prior to check-in.`, `Miễn phí hủy trước mốc ${p.freeCancellationHours} giờ trước nhận phòng.`)} ${tr('Cancellation fee after cutoff', 'Phí hủy sau hạn')}: ${fee(p.lateFee)}. ${tr('No-show', 'Không đến')}: ${fee(p.noShowFee)}. ${p.code === 'FLEXIBLE' ? tr('Late arrival with notice: held for paid room nights.', 'Báo trước đến muộn: giữ phòng theo số đêm đã thanh toán.') : tr('Late arrival with notice: agree arrival before original check-out.', 'Báo trước đến muộn: thỏa thuận giờ đến trước giờ trả phòng ban đầu.')}`;
  const methods = useLiveData<{
    methods: string[]; provider?: string; environment?: string;
  }>('/payments/methods');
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
      if (!quote || !accepted)
        return;
      const body = {
        ...payload(),
        ...Object.fromEntries(Object.entries(guest).map(([k, v]) => [k, v.trim()])),
        guaranteeMode: 'HOLD', paymentChoice: rate === 'NON_REFUNDABLE' ? 'FULL' : paymentChoice, paymentChannel, policyVersion: quote.paymentPolicy.version, acceptedLocale: locale,
        acceptedTerms: true,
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
          const started = await apiRequest<{ paymentUrl: string | null }>(`/payments/${encodeURIComponent(data.code)}/start`, { method: 'POST', body: { lookupToken: data.lookupToken }, token, notifications: 'errors' });
          if (started.data.paymentUrl) redirectToPayment(started.data.paymentUrl, data.code, data.paymentOrder.id);
        } catch { /* existing hold is recoverable from My Reservations */ }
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
    return <main className="container-site py-24">
      {tr('Loading your stay…', 'Đang tải kỳ nghỉ…')}
    </main>;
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
    <section className="container-site pb-24 grid gap-10 lg:grid-cols-[1fr_370px]">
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
            try { const { data } = await apiRequest<BookingRecord>('/bookings/lookup', { method: 'POST', body: { code: result.code, lookupToken: result.lookupToken }, notifications: 'errors' }); setResult({ ...data, lookupToken: result.lookupToken }); } catch { /* API client reports error */ }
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
              {plans.loading && <p className="body-copy">{tr('Loading rate plans…', 'Đang tải gói giá…')}</p>}
              {(plans.data ?? []).map(p => [p.code, p.code === 'FLEXIBLE' ? tr('Flexible', 'Linh hoạt') : tr('Non-refundable', 'Không hoàn tiền'), policyDescription(p)]).map(([id, name, desc]) => <label className={`flex gap-4 border p-6 ${rate === id ? 'border-gold bg-surface-alt' : 'border-line bg-paper'}`} key={id}>
                <input type="radio" name="rate" value={id} checked={rate === id} onChange={() => setRate(id)} className="accent-gold" />
                <span>
                  <strong className="font-display text-3xl">
                    {name}
                  </strong>
                  <span className="body-copy block mt-2">
                    {desc}
                  </span>
                </span>
              </label>)}
            </div>
          </>}
          {stage === 1 && <>
            <Eyebrow>
              {tr('02 / PERSONALISE YOUR STAY', '02 / DỊCH VỤ')}
            </Eyebrow>
            <h2 className="font-display mt-5 text-5xl">
              {tr('A little extra.', 'Thêm trải nghiệm.')}
            </h2>
            {services.loading ? <p>
              {tr('Loading services…', 'Đang tải dịch vụ…')}
            </p> : services.failed ? <button type="button" className="btn-outline" onClick={services.reload}>
              {tr('Retry loading services', 'Tải lại dịch vụ')}
            </button> : <div className="mt-6 grid gap-4">
              {(services.data ?? []).map(s => <label key={s.code} className="flex gap-5 items-center justify-between border border-line bg-paper p-5">
                <span>
                  <strong className="font-display text-3xl">
                    {(locale === 'vi' ? s.nameVi : null) || s.name}
                  </strong>
                  <span className="body-copy block">{money(s.priceVnd)} / {(locale === 'vi' ? s.unitVi : null) || s.unit}</span>
                </span>
                <input aria-label={(locale === 'vi' ? s.nameVi : null) || s.name} type="number" min={0} max={30} step={1} className="field-control max-w-24" placeholder="0" value={extras[s.code] ?? 0} onChange={e => setExtras(v => ({ ...v, [s.code]: Number(e.target.value) }))} />
              </label>)}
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
              <p className="body-copy">{policyDescription(quote.ratePolicy)}</p>
              {quote.rateLines.map(line => <div className="flex flex-wrap justify-between gap-2" key={line.date}><span>{prettyDate(line.date, locale)}</span><span>{money(line.amountVnd)}</span></div>)}
              <strong>{tr('Total', 'Tổng tiền')}: {money(quote.totalVnd)}</strong>
            </div>
            <div className="my-6 grid gap-3 border border-line bg-paper p-5">
              <h3 className="font-display text-2xl">{tr('Payment', 'Thanh toán')}</h3>
              {methods.data?.provider === 'MOCK' && <p className="eyebrow">MOCK · {tr('TEST ONLY — no real money', 'CHỈ KIỂM THỬ — không dùng tiền thật')}</p>}
              {rate === 'FLEXIBLE' && quote.paymentPolicy.requiredDepositVnd > 0 && quote.paymentPolicy.requiredDepositVnd < quote.totalVnd && <label className="flex flex-wrap items-center gap-3 border border-line p-4"><input type="radio" name="paymentChoice" checked={paymentChoice === 'DEPOSIT'} onChange={() => setPaymentChoice('DEPOSIT')} />{tr('First-night deposit', 'Cọc đêm đầu')} <strong className="ml-auto">{money(quote.paymentPolicy.requiredDepositVnd)}</strong></label>}
              <label className="flex flex-wrap items-center gap-3 border border-line p-4"><input type="radio" name="paymentChoice" checked={paymentChoice === 'FULL'} onChange={() => setPaymentChoice('FULL')} />{tr('Pay in full', 'Thanh toán toàn bộ')} <strong className="ml-auto">{money(quote.totalVnd)}</strong></label>
              <p>{tr('Pay now', 'Thanh toán ngay')}: <strong>{money(paymentChoice === 'FULL' ? quote.totalVnd : quote.paymentPolicy.requiredDepositVnd)}</strong></p>
              <p>{tr('Due at check-in', 'Còn lại khi nhận phòng')}: {money(paymentChoice === 'FULL' ? 0 : quote.totalVnd - quote.paymentPolicy.requiredDepositVnd)}</p>
              <fieldset className="grid gap-2"><legend className="field-label">{tr('Payment method', 'Phương thức thanh toán')}</legend>
                {[['VNPAYQR', 'VNPAY QR', 'VNPAY QR'], ['VNBANK', 'Domestic ATM / Banking', 'ATM / ngân hàng nội địa'], ['INTCARD', 'International cards', 'Thẻ quốc tế']].filter(([id]) => methods.data?.methods.includes(id)).map(([id, en, vi]) => <label key={id} className="flex items-center gap-3 border border-line p-4"><input type="radio" name="paymentChannel" checked={paymentChannel === id} onChange={() => setPaymentChannel(id)} />{tr(en, vi)}</label>)}
              </fieldset>
              {!methods.data?.methods.length && <p role="status">{tr('Online payment is not configured yet.', 'Chưa cấu hình thanh toán trực tuyến.')}</p>}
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
            </button> : <Link className="btn-outline" href="/availability">
              {tr('BACK TO ROOMS', 'QUAY LẠI PHÒNG')}
            </Link>}
            <button className="btn-primary" type="submit" disabled={busy || (stage === 0 && !plans.data?.some(p => p.code === rate)) || (stage === 3 && (!accepted || !methods.data?.methods.includes(paymentChannel)))}>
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
          {!quote && !result && <p className="body-copy mt-5">
            {tr('Final rates and availability will be calculated by the server before confirmation.', 'Máy chủ sẽ tính giá cuối cùng và kiểm tra phòng trống trước khi xác nhận.')}
          </p>}
        </div>
      </aside>
    </section>
  </>;
}

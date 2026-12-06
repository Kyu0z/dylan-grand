'use client';
import { ServiceSkeleton, ReviewSkeleton, RoomSkeleton } from '@/components/skeleton';
import { useState, useRef, type FormEvent } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/language-provider';
import { SelectField } from '@/components/form-controls';
import { Icon } from '@/components/icons';
import { Photo, PageIntro, Eyebrow, SectionTitle, Arrow } from '@/components/ui';
import { photos, money, prettyDate, dayISO } from '@/lib/data';
import { apiRequest } from '@/lib/api-client';
import { useLiveData, useRooms, useWishlist, type Service, type Review } from '@/lib/live-data';
export default function ExperiencesPage() {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const services = useLiveData<Service[]>('/services');
  const reviews = useLiveData<Review[]>('/reviews');
  const catalog = useRooms();
  const { rooms } = catalog;
  const wish = useWishlist();
  const savedRooms = rooms.filter(room => wish.codes.includes(room.id));
  const [contact, setContact] = useState({ name: '', email: '', topic: 'General enquiry', message: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const lock = useRef(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current)
      return;
    lock.current = true;
    setBusy(true);
    setSent(false);
    try {
      await apiRequest('/contact', { method: 'POST', body: contact });
      setSent(true);
      setContact({ name: '', email: '', topic: 'General enquiry', message: '' });
    }
    catch { /* API client shows the error */ }
    finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function state(d: {
    loading: boolean;
    failed: boolean;
    reload: () => void;
  }, empty: boolean) {
    return d.loading ? null : d.failed ? <button className="btn-outline" onClick={d.reload}>
      {tr('Unable to load. Retry', 'Không tải được. Thử lại')}
    </button> : empty ? <p className="body-copy">
      {tr('No items available.', 'Chưa có dữ liệu.')}
    </p> : null;
  }
  return <>
    <PageIntro crumb={tr('EXPERIENCES & SERVICES', 'TRẢI NGHIỆM & DỊCH VỤ')} title={tr('Stay a little', 'Tận hưởng')} italic={tr('longer.', 'thêm một chút.')} description={tr('Discover our hotel services and plan your stay.', 'Khám phá dịch vụ khách sạn và lên kế hoạch lưu trú.')} />
    <section className="grid lg:grid-cols-[55%_45%]">
      <Photo src={photos.pool} alt={tr('Hotel pool', 'Hồ bơi khách sạn')} className="min-h-[390px]" />
      <div className="flex flex-col justify-center bg-forest p-9 text-surface md:p-17">
        <Eyebrow light>
          {tr('AN INVITATION TO SLOW DOWN', 'LỜI MỜI SỐNG CHẬM')}
        </Eyebrow>
        <h2 className="display mt-7 text-6xl">
          {tr('Made for', 'Dành cho')}
          <em>
            {tr('the moment.', 'từng khoảnh khắc.')}
          </em>
        </h2>
      </div>
    </section>
    <section id="services" className="container-site section-pad">
      <SectionTitle index={tr('01 / EXPERIENCES', '01 / TRẢI NGHIỆM')} title={tr('A little space to', 'Không gian để')} italic={tr('simply be.', 'tận hưởng.')} />
      {services.loading ? <ServiceSkeleton /> : state(services, !services.data?.length)}
      <div className="grid gap-8 md:grid-cols-2">
        {(services.data ?? []).map((s, index) => {
          const name = (locale === 'vi' ? s.nameVi : null) || s.name;
          const unit = (locale === 'vi' ? s.unitVi : null) || s.unit;
          const subtitle = (locale === 'vi' ? s.eyebrowVi || s.eyebrowEn : s.eyebrowEn || s.eyebrowVi) || tr('HOTEL EXPERIENCE', 'TRẢI NGHIỆM KHÁCH SẠN');
          const description = locale === 'vi' ? s.descriptionVi || s.descriptionEn : s.descriptionEn || s.descriptionVi;
          return <article key={s.code} className="group flex h-full min-w-0 flex-col overflow-hidden border border-line bg-paper">
            {s.imageUrl ? <Photo src={s.imageUrl} alt={name} className="aspect-[3/2]" /> : <div className="grid aspect-[3/2] place-items-center bg-surface-alt px-6 text-center">
              <span className="eyebrow text-muted">{name}</span>
            </div>}
            <div className="flex flex-1 flex-col p-6 md:p-8">
              <Eyebrow>{String(index + 1).padStart(2, '0')} / {subtitle}</Eyebrow>
              <h3 className="font-display mt-4 break-words text-4xl leading-tight">{name}</h3>
              {description && <p className="body-copy mt-3 whitespace-pre-wrap break-words">{description}</p>}
              <div className="mt-auto pt-12">
                <div className="flex flex-wrap items-end justify-between gap-5 border-t border-line pt-6">
                  <div className="min-w-0">
                    <Eyebrow>{tr('FROM', 'TỪ')}</Eyebrow>
                    <strong className="mt-2 block text-base font-medium">{money(s.priceVnd)}</strong>
                    <span className="mt-1 block break-words text-xs leading-relaxed text-muted">{unit}</span>
                  </div>
                  <Link href="/availability" className="btn-outline">
                    {tr('ADD TO STAY', 'THÊM VÀO KỲ NGHỈ')} <Arrow diagonal />
                  </Link>
                </div>
              </div>
            </div>
          </article>;
        })}
      </div>
    </section>
    <section id="reviews" className="section-pad bg-paper">
      <div className="container-site">
        <SectionTitle index={tr('02 / GUEST REVIEWS', '02 / ĐÁNH GIÁ')} title={tr('Thoughts from', 'Cảm nhận từ')} italic={tr('our guests.', 'khách lưu trú.')} />
        {reviews.loading ? <ReviewSkeleton /> : state(reviews, !reviews.data?.length)}
        {!reviews.loading && !reviews.failed && !!reviews.data?.length && (
          <div className="grid gap-6 md:grid-cols-2">
            {reviews.data.map(r => (
              <article key={r.id} className={`flex min-w-0 flex-col border border-line bg-paper p-6 md:p-7 ${reviews.data?.length === 1 ? 'md:col-span-2' : ''}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div role="img" aria-label={tr(`${r.stars} out of 5 stars`, `${r.stars} trên 5 sao`)} className="flex items-center gap-1 text-forest">
                    {Array.from({ length: 5 }, (_, index) => (
                      <Icon key={index} name="star" size={19} className="shrink-0" filled={index < r.stars} aria-hidden="true" />
                    ))}
                  </div>
                  <time dateTime={r.createdAt} className="text-xs text-muted">
                    {prettyDate(dayISO(new Date(r.createdAt)), locale)}
                  </time>
                </div>
                <blockquote className="font-display my-4 max-w-[72ch] whitespace-pre-wrap break-words text-[clamp(1.35rem,2vw,1.75rem)] leading-relaxed">
                  “{r.comment}”
                </blockquote>
                {r.response && (
                  <div className="mt-auto pt-3">
                    <div className="border-l-2 border-forest bg-surface px-4 py-4 md:px-5">
                      <h3 className="text-xs font-semibold text-forest">
                        {tr('Response from Dylan Grand Hotel', 'Phản hồi từ Dylan Grand Hotel')}
                      </h3>
                      <p className="body-copy mt-2 whitespace-pre-wrap break-words">
                        {r.response}
                      </p>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        <Link href="/reservations" className="line-link mt-7">
          {tr('REVIEW YOUR COMPLETED STAY', 'ĐÁNH GIÁ KỲ NGHỈ ĐÃ HOÀN TẤT')}
          <Icon name="arrow-right" size={15} className="shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </section>
    <section id="saved" className="container-site section-pad">
      <SectionTitle index={tr('03 / YOUR SAVED ROOMS', '03 / PHÒNG ĐÃ LƯU')} title={tr('Spaces to', 'Không gian')} italic={tr('remember.', 'đáng nhớ.')} />
      {(catalog.loading || wish.loading) && <RoomSkeleton variant="saved" />}
      {!catalog.loading && !wish.loading && (catalog.failed || wish.failed) && (
        <p role="alert">
          {tr('Unable to load saved rooms.', 'Không thể tải phòng đã lưu.')} {catalog.failed && <button className="btn-outline" onClick={catalog.reload}>{tr('Retry', 'Thử lại')}</button>}
        </p>
      )}
      {!catalog.loading && !wish.loading && !catalog.failed && !wish.failed && (
        savedRooms.length ? (
          <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {savedRooms.map(r => (
              <article key={r.id} className="flex h-full min-w-0 flex-col overflow-hidden border border-line bg-paper">
                <Link href={`/rooms?room=${encodeURIComponent(r.id)}`} className="block">
                  <Photo src={r.images[0]} alt={r.name} className="aspect-[4/3]" />
                </Link>
                <div className="flex flex-1 flex-col items-start gap-3 p-5 md:p-6">
                  <h3 className="font-display break-words text-3xl leading-tight">
                    {r.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Icon name="user" size={15} className="shrink-0" aria-hidden="true" />
                      {tr(`Up to ${r.guests} guests`, `Tối đa ${r.guests} khách`)}
                    </span>
                    <span>
                      {tr('From', 'Từ')} <strong className="font-medium text-ink">{money(r.price)}</strong> {tr('/ night', '/ đêm')}
                    </span>
                  </div>
                  <div className="mt-auto w-full pt-3">
                    <Link href={`/rooms?room=${encodeURIComponent(r.id)}`} className="line-link">
                      {tr('VIEW ROOM', 'XEM PHÒNG')} <Icon name="arrow-up-right" size={15} className="shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4 border border-line bg-paper px-6 py-9 text-center md:py-12">
            <Icon name="heart" size={28} className="shrink-0 text-forest" aria-hidden="true" />
            <h3 className="font-display text-3xl">
              {tr('Your personal collection', 'Bộ sưu tập của riêng bạn')}
            </h3>
            <p className="body-copy">{tr('No saved rooms yet.', 'Chưa có phòng đã lưu.')}</p>
            <Link href="/rooms" className="btn-outline min-w-0 max-w-full justify-center text-center">
              <span className="min-w-0 break-words">
                {tr('EXPLORE ROOMS', 'KHÁM PHÁ PHÒNG')}
              </span>
              <Icon name="arrow-up-right" size={15} className="shrink-0" aria-hidden="true" />
            </Link>
          </div>
        )
      )}
      {(savedRooms.length > 0 || catalog.loading || wish.loading || catalog.failed || wish.failed) && (
        <Link href="/rooms" className="line-link mt-7">
          {tr('EXPLORE ROOMS', 'KHÁM PHÁ PHÒNG')}
          <Icon name="arrow-right" size={15} className="shrink-0" aria-hidden="true" />
        </Link>
      )}
    </section>
    <section id="contact" className="section-pad bg-paper">
      <div className="container-site grid items-start gap-8 lg:grid-cols-2 lg:gap-12">
        <div className="min-w-0">
          <Eyebrow>
            {tr("04 / LET'S CONNECT", '04 / LIÊN HỆ')}
          </Eyebrow>
          <h2 className="section-heading mt-6">
            {tr("We'd love to", 'Chúng tôi mong')}{' '}
            <em>
              {tr('hear from you.', 'được lắng nghe.')}
            </em>
          </h2>
          <p className="body-copy mt-5">
            {tr('The Dylan Grand Hotel team is always here to help you plan your stay.', 'Đội ngũ Dylan Grand Hotel luôn sẵn sàng hỗ trợ bạn lên kế hoạch cho kỳ nghỉ.')}
          </p>
          <Photo src={photos.lobby} alt={tr('Dylan Grand Hotel', 'Khách sạn Dylan Grand')} fixedPanel className="mt-8 aspect-[16/9] w-full overflow-hidden rounded-none [&>img]:rounded-none [&>span]:rounded-none" />
        </div>
        <form className="grid min-w-0 content-start gap-5 rounded-none border border-line bg-paper p-5 md:p-8" onSubmit={submit}>
          <Eyebrow>{tr('CONCIERGE ENQUIRY', 'YÊU CẦU HỖ TRỢ')}</Eyebrow>
          <label>
            <span className="field-label">
              {tr('YOUR NAME', 'HỌ TÊN')}
            </span>
            <input className="field-control" required maxLength={120} placeholder={tr('Enter your full name', 'Nhập họ và tên')} value={contact.name} onChange={e => setContact(v => ({ ...v, name: e.target.value }))} />
          </label>
          <label>
            <span className="field-label">EMAIL</span>
            <input className="field-control" required type="email" maxLength={180} placeholder="name@example.com" value={contact.email} onChange={e => setContact(v => ({ ...v, email: e.target.value }))} />
          </label>
          <SelectField label={tr('SUBJECT', 'CHỦ ĐỀ')} value={contact.topic} options={[{ value: 'General enquiry', label: tr('General enquiry', 'Câu hỏi chung') }, { value: 'Reservation enquiry', label: tr('Reservation enquiry', 'Đặt phòng') }, { value: 'Experiences', label: tr('Experiences', 'Trải nghiệm') }]} onValueChange={topic => setContact(v => ({ ...v, topic }))} />
          <label>
            <span className="field-label">
              {tr('MESSAGE', 'NỘI DUNG')}
            </span>
            <textarea className="field-control min-h-40" required minLength={10} maxLength={2000} placeholder={tr('How can we help you?', 'Chúng tôi có thể giúp gì cho bạn?')} value={contact.message} onChange={e => setContact(v => ({ ...v, message: e.target.value }))} />
          </label>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? tr('Sending…', 'Đang gửi…') : tr('SEND ENQUIRY', 'GỬI LIÊN HỆ')}
            <Icon name="arrow-right" size={15} className="shrink-0" aria-hidden="true" />
          </button>
          {sent && <p role="status">
            {tr('Your enquiry has been recorded for hotel staff.', 'Yêu cầu của bạn đã được ghi nhận để nhân viên xử lý.')}
          </p>}
        </form>
      </div>
    </section>
  </>;
}

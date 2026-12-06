import { Icon } from '@/components/icons';
import { Eyebrow } from '@/components/ui';
import { money, prettyDate } from '@/lib/data';
import { bookingStatus, type BookingRecord } from '@/lib/live-data';

type Locale = 'en' | 'vi';
export const reservationFilters = ['ALL', 'PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW', 'EXPIRED'] as const;
export type ReservationFilter = typeof reservationFilters[number];

export function matchesReservationFilter(booking: Pick<BookingRecord, 'status'>, filter: ReservationFilter) {
  return filter === 'ALL' || booking.status === filter;
}

export function canWriteReview(booking: Pick<BookingRecord, 'status' | 'hasReview' | 'review'>) {
  return booking.status === 'CHECKED_OUT' && booking.hasReview === false && !booking.review;
}

export function journalDate(value: string, locale: Locale) {
  const date = new Date(value.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(date);
}

export function ReviewStars({ value, locale, onChange }: { value: number; locale: Locale; onChange?: (value: number) => void; }) {
  const ratingLabel = (n: number) => locale === 'vi' ? `${n} trên 5 sao` : `${n} out of 5 stars`;
  return <div className={`journal-stars${onChange ? ' journal-stars-editable' : ''}`} role={onChange ? 'group' : 'img'} aria-label={onChange ? (locale === 'vi' ? 'Chọn số sao' : 'Choose rating') : ratingLabel(value)}>
    {[1, 2, 3, 4, 5].map(n => onChange ? <button
      key={n} type="button" aria-label={ratingLabel(n)} aria-pressed={n === value} onClick={() => onChange(n)}
    ><Icon name="star" size={26} filled={n <= value} aria-hidden="true" /></button> : <Icon key={n} name="star" size={18} filled={n <= value} aria-hidden="true" />)}
  </div>;
}

export function StayReview({ booking, locale, onReview }: { booking: BookingRecord; locale: Locale; onReview?: () => void; }) {
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  if (booking.status !== 'CHECKED_OUT') return null;
  const review = booking.review;
  if (!review) {
    // Distinguish an older/incomplete API response from a genuinely unreviewed stay.
    if (!canWriteReview(booking)) return <div className="journal-review">
      <p className="text-sm text-muted">{tr('Review details are unavailable. Please refresh your reservations.', 'Chưa tải được chi tiết đánh giá. Vui lòng tải lại đặt phòng.')}</p>
    </div>;
    if (!onReview) return null;
    return <div className="journal-review journal-review-invitation">
      <div>
        <Eyebrow>{tr('Share your experience', 'Chia sẻ trải nghiệm')}</Eyebrow>
        <h4 className="font-display text-2xl mt-2">{tr('How was your stay?', 'Kỳ nghỉ của bạn thế nào?')}</h4>
        <p className="body-copy mt-2">{tr('We would love to hear about your time with us.', 'Chúng tôi rất trân trọng những chia sẻ của bạn.')}</p>
      </div>
      <button type="button" className="btn-primary" aria-haspopup="dialog" onClick={onReview}>{tr('Write a review', 'Viết đánh giá')} <Icon name="arrow-up-right" size={16} /></button>
    </div>;
  }
  return <div className="journal-review">
    <div className="journal-review-header">
      <div>
        <h4 className="font-display text-2xl">{tr('Your review', 'Đánh giá của bạn')}</h4>
        <p className="text-sm text-muted mt-2">{tr('Submitted', 'Đã gửi')} · {journalDate(review.createdAt, locale)}</p>
      </div>
      <ReviewStars value={review.stars} locale={locale} />
    </div>
    <p className="body-copy journal-review-copy">{review.comment}</p>
    {review.response?.trim() ? <div className="journal-hotel-response">
      <p className="journal-response-label"><Icon name="check" size={16} aria-hidden="true" /> {tr('Response from Dylan Grand Hotel', 'Phản hồi từ Dylan Grand Hotel')}</p>
      <p className="body-copy journal-review-copy">{review.response}</p>
    </div> : <p className="text-sm text-muted mt-4">{tr('Awaiting hotel response', 'Khách sạn chưa phản hồi')}</p>}
  </div>;
}

export function StayJournalCard({ booking, locale, onDetails, onReview }: { booking: BookingRecord; locale: Locale; onDetails: () => void; onReview: () => void; }) {
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const status = booking.status;
  const nights = Math.round((Date.parse(booking.checkOut.slice(0, 10)) - Date.parse(booking.checkIn.slice(0, 10))) / 86400000);
  const milestones = [
    { text: tr('Reservation created', 'Đã đặt phòng'), done: true },
    { text: bookingStatus(status, locale), done: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'].includes(status) },
    ...(status === 'CHECKED_OUT' ? [
      { text: booking.hasReview || booking.review ? tr('Review submitted', 'Đã đánh giá') : tr('Review your stay', 'Chờ đánh giá'), done: Boolean(booking.hasReview || booking.review) },
      ...(booking.review ? [{ text: booking.review.response?.trim() ? tr('Hotel responded', 'Khách sạn đã phản hồi') : tr('Awaiting response', 'Chờ phản hồi'), done: Boolean(booking.review.response?.trim()) }] : []),
    ] : status === 'CONFIRMED' ? [
      { text: tr('Check-in', 'Nhận phòng'), done: false }, { text: tr('Check-out', 'Trả phòng'), done: false },
    ] : status === 'CHECKED_IN' ? [{ text: tr('Check-out', 'Trả phòng'), done: false }] : []),
  ];
  return <div className="reservation-chapter">
    <div className="journal-chapter-date"><Eyebrow>{journalDate(booking.checkIn, locale)}</Eyebrow></div>
    <article className="journal-stay-card">
      <div className="journal-card-header">
        <Eyebrow>{booking.code}</Eyebrow>
        <span className="journal-status" data-status={status}>{bookingStatus(status, locale)}</span>
      </div>
      <div className="journal-card-main">
        <div className="min-w-0">
          <h3 className="font-display journal-room-title">{locale === 'vi' ? booking.roomType.nameVi : booking.roomType.nameEn}</h3>
          <p className="body-copy mt-3">{prettyDate(booking.checkIn, locale)} – {prettyDate(booking.checkOut, locale)}</p>
          <p className="journal-guest-meta">
            {Number.isFinite(nights) && nights > 0 && <span><Icon name="moon" size={16} aria-hidden="true" /> {locale === 'vi' ? `${nights} đêm đặt` : `${nights} booked ${nights === 1 ? 'night' : 'nights'}`}</span>}
            <span><Icon name="user" size={16} aria-hidden="true" /> {booking.guest.name}</span>
          </p>
        </div>
        <div className="journal-price">
          <p className="text-sm text-muted">{tr('Reservation total', 'Tổng đặt phòng')}</p>
          <strong>{money(booking.totalVnd)}</strong>
          {booking.dueVnd !== booking.totalVnd && <p className="text-sm text-muted mt-2">{tr('Amount due', 'Phải trả')}: {money(booking.dueVnd)}</p>}
        </div>
      </div>
      <div className="journal-card-actions"><button type="button" className="btn-outline" aria-haspopup="dialog" onClick={onDetails}>{tr('Details', 'Chi tiết')} <Icon name="arrow-up-right" size={16} /></button></div>
      <ol className="journal-milestones" aria-label={tr('Stay milestones', 'Các mốc kỳ nghỉ')}>
        {milestones.map((item, i) => <li key={i} data-done={item.done}>
          {item.done ? <Icon name="check" size={16} aria-hidden="true" /> : <span className="journal-milestone-pending" aria-hidden="true" />}{item.text}
        </li>)}
      </ol>
      <StayReview booking={booking} locale={locale} onReview={onReview} />
    </article>
  </div>;
}

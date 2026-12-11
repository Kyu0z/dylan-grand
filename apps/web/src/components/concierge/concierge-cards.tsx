'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/icons';
import { Photo } from '@/components/ui';
import { useI18n } from '@/components/language-provider';
import { money } from '@/lib/data';
import { saveStay } from '@/lib/storage';
import type { Availability, Hotel, RatePolicy, RoomRecord, Service } from '@/lib/live-data';
export type StayQuery = {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
};
type Room = Pick<RoomRecord, 'code' | 'nameEn' | 'nameVi' | 'maxGuests' | 'sizeSqm' | 'baseRateVnd' | 'bedsEn' | 'bedsVi'> & {
  imageUrl?: string | null;
};
type Quote = StayQuery & {
  roomTypeCode: string;
  ratePlan: string;
  nights: number;
  availableRooms: number;
  totalVnd: number;
  roomTotalVnd: number;
  extraTotalVnd: number;
  payNowVnd: number;
  rateLines: {
    date: string;
    amountVnd: number;
  }[];
};
export type ConciergeResult = ({
  kind: 'hotel';
} & Pick<Hotel, 'nameEn' | 'nameVi' | 'address' | 'email' | 'phone' | 'checkInTime' | 'checkOutTime'>) | {
  kind: 'rooms';
  items: Room[];
} | ({
  kind: 'availability';
} & Availability & StayQuery) | ({
  kind: 'quote';
} & Quote) | {
  kind: 'services';
  items: Service[];
} | {
  kind: 'plans';
  items: RatePolicy[];
} | {
  kind: 'error';
  code: string;
};
export function ConciergeCard({ result, close }: {
  result: ConciergeResult;
  close: () => void;
}) {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const router = useRouter();
  const availability = (stay: StayQuery, room: string) => {
    saveStay({ checkin: stay.checkIn, checkout: stay.checkOut, adults: stay.adults, children: stay.children, count: 1, room, rate: 'flexible', promo: '', breakfast: false, transfer: false, lateCheckout: false });
    close();
    router.push(`/availability?stay=1&room=${encodeURIComponent(room)}`);
  };
  switch (result.kind) {
    case 'hotel': return <div className="dgc-card">
   <h3>{tr(result.nameEn, result.nameVi)}</h3>
   <p>{result.address}</p><p>{result.email}</p><p>{result.phone}</p>
   <p>{tr('Check-in', 'Nhận phòng')}: {result.checkInTime} · {tr('Check-out', 'Trả phòng')}: {result.checkOutTime}</p>
   <Link href="/experiences#contact" onClick={close}>{tr('Contact the hotel', 'Liên hệ khách sạn')} <Icon name="arrow-up-right" size={14}/></Link>
  </div>;
    case 'rooms': return <div className="dgc-card-stack">
   {result.items.map(room => <article className="dgc-card dgc-image-card" key={room.code}>
    {room.imageUrl && <Photo src={room.imageUrl} alt={tr(room.nameEn, room.nameVi)} className="dgc-photo"/>}
    <div className="dgc-card-copy"><h3>{tr(room.nameEn, room.nameVi)}</h3>
     <p>{room.maxGuests} {tr('guests', 'khách')}{room.sizeSqm ? ` · ${room.sizeSqm} m²` : ''}</p>
     <p>{tr(room.bedsEn ?? '', room.bedsVi ?? room.bedsEn ?? '')}</p>
     <strong>{money(room.baseRateVnd)}</strong><small>{tr('Base rate / night, not a quote', 'Giá cơ bản / đêm, chưa phải báo giá')}</small>
     <Link href={`/rooms?room=${encodeURIComponent(room.code)}`} onClick={close}>{tr('Explore room', 'Khám phá phòng')} <Icon name="arrow-up-right" size={14}/></Link>
    </div>
   </article>)}
   {!result.items.length && <p>{tr('No published rooms.', 'Chưa có hạng phòng công khai.')}</p>}
  </div>;
    case 'availability': {
      const rooms = result.roomTypes.filter(r => r.availableRooms > 0);
      return <div className="dgc-card"><small>{tr('Live availability · Flexible room only', 'Tồn phòng hiện tại · Tiền phòng Flexible')}</small>
    <h3>{result.checkIn} — {result.checkOut}</h3>
    <p>{result.adults + result.children} {tr('guests', 'khách')}</p>
    {!rooms.length && <p>{tr('No continuously available rooms for these dates.', 'Không có phòng trống liên tục trong kỳ này.')}</p>}
    {rooms.map(room => <div className="dgc-line" key={room.roomTypeCode}>
     <span>{room.roomTypeName}<small>{room.availableRooms} {tr('available', 'còn trống')} · {room.nights} {tr('nights', 'đêm')}</small></span>
     <div className="dgc-right"><strong>{money(room.totalRoomPriceVnd)}</strong><button type="button" onClick={() => availability(result, room.roomTypeCode)}>{tr('View & book', 'Xem và đặt')} <Icon name="arrow-right" size={14}/></button></div>
    </div>)}
    <small>{tr('Availability and prices are rechecked before booking.', 'Tồn phòng và giá được kiểm tra lại trước khi đặt.')}</small>
   </div>;
    }
    case 'quote': return <div className="dgc-card"><small>{tr('Live quotation · No room held', 'Báo giá hiện tại · Chưa giữ phòng')}</small>
   <h3>{result.ratePlan === 'FLEXIBLE' ? 'Flexible' : 'Non-refundable'}</h3><p>{result.roomTypeCode} · {result.checkIn} — {result.checkOut}</p>
   <details><summary>{tr('Nightly breakdown', 'Chi tiết từng đêm')}</summary>{result.rateLines.map(line => <div className="dgc-line" key={line.date}><span>{line.date}</span><strong>{money(line.amountVnd)}</strong></div>)}</details>
   <div className="dgc-line"><span>{tr('Room total', 'Tiền phòng')}</span><strong>{money(result.roomTotalVnd)}</strong></div>
   <div className="dgc-line"><span>{tr('Extras', 'Dịch vụ')}</span><strong>{money(result.extraTotalVnd)}</strong></div>
   <div className="dgc-line"><span>{tr('Total', 'Tổng cộng')}</span><strong>{money(result.totalVnd)}</strong></div>
   <p>{tr('Initial payment (default option)', 'Thanh toán ban đầu (lựa chọn mặc định)')}: {money(result.payNowVnd)}</p>
   <button className="dgc-primary" type="button" onClick={() => availability(result, result.roomTypeCode)}>{tr('Continue to room search', 'Tiếp tục tìm phòng')} <Icon name="arrow-right" size={16}/></button>
   <small>{tr('Choose your rate and extras again in the booking flow; final price is revalidated.', 'Chọn lại gói giá và dịch vụ trong luồng đặt phòng; giá cuối được xác minh lại.')}</small>
  </div>;
    case 'services': return <div className="dgc-card-stack">{result.items.map(service => <article className="dgc-card dgc-image-card" key={service.code}>
   {service.imageUrl && <Photo src={service.imageUrl} alt={tr(service.name, service.nameVi ?? service.name)} className="dgc-photo"/>}
   <div className="dgc-card-copy"><h3>{tr(service.name, service.nameVi ?? service.name)}</h3><strong>{money(service.priceVnd)}</strong><small>{tr(service.unit, service.unitVi ?? service.unit)}</small><Link href="/experiences#services" onClick={close}>{tr('Explore services', 'Khám phá dịch vụ')} <Icon name="arrow-up-right" size={14}/></Link></div>
  </article>)}{!result.items.length && <p>{tr('No active services.', 'Chưa có dịch vụ hoạt động.')}</p>}</div>;
    case 'plans': return <div className="dgc-card">{result.items.map(plan => <div className="dgc-line" key={plan.code}><span>{plan.code === 'FLEXIBLE' ? 'Flexible' : 'Non-refundable'}<small>{plan.freeCancellationHours === null ? tr('Standard room charge is non-refundable', 'Tiền phòng không hoàn theo điều kiện thông thường') : tr(`Free room cancellation at least ${plan.freeCancellationHours} hours before check-in`, `Miễn phí hủy tiền phòng trước giờ nhận phòng ít nhất ${plan.freeCancellationHours} giờ`)}</small></span><strong>{plan.discountPercent}%</strong></div>)}<Link href="/booking-policy" onClick={close}>{tr('Full booking policy', 'Chính sách đặt phòng')} <Icon name="arrow-up-right" size={14}/></Link></div>;
    case 'error': return <p role="status">{tr('Unable to verify these details. Please use the regular booking page.', 'Chưa thể xác minh thông tin. Vui lòng sử dụng trang đặt phòng.')}</p>;
    default: return null;
  }
}

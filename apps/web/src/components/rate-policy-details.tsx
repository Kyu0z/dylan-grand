'use client';

import { useI18n } from '@/components/language-provider';
import type { PaymentPolicy, RatePolicy } from '@/lib/live-data';

export function RatePolicyDetails({ policy, paymentPolicy }: { policy: RatePolicy; paymentPolicy?: PaymentPolicy }) {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => (locale === 'vi' ? vi : en);
  const fee = (rule: string) => {
    if (rule === 'FULL') return tr('Full room charge', 'Toàn bộ tiền phòng');
    if (rule === 'GUARANTEED_NIGHTS') return tr('Charge for guaranteed room nights', 'Tiền các đêm phòng được đảm bảo');
    if (rule === 'FIRST_NIGHT') return tr('Up to the first night', 'Tối đa tiền đêm đầu');
    if (rule === 'NONE') return tr('No fee', 'Không tính phí');
    return tr('See booking policy', 'Xem chính sách đặt phòng');
  };
  const modern = paymentPolicy ? paymentPolicy.version === '1.3' : policy.noShowFee === 'GUARANTEED_NIGHTS' || policy.code === 'NON_REFUNDABLE';
  const rows = [
    [tr('Room discount', 'Giảm giá phòng'), policy.discountPercent > 0 ? `${policy.discountPercent}%` : tr('No discount', 'Không giảm giá')],
    [tr('Prepayment', 'Trả trước'), policy.code === 'FLEXIBLE' ? tr('First-night deposit or full payment', 'Cọc đêm đầu hoặc thanh toán toàn bộ') : tr('Full payment', 'Thanh toán toàn bộ')],
    [tr('Balance due', 'Thu số dư'), policy.code !== 'FLEXIBLE' ? tr('Not applicable', 'Không áp dụng') : paymentPolicy && paymentPolicy.balanceDue !== 'CHECK_OUT' ? tr('At check-in', 'Khi nhận phòng') : tr('At check-out', 'Khi trả phòng')],
    [tr('Free cancellation', 'Hủy miễn phí'), policy.freeCancellationHours === null
      ? tr('Not available', 'Không áp dụng')
      : tr(`At least ${policy.freeCancellationHours} hours before check-in`, `Trước giờ nhận phòng ít nhất ${policy.freeCancellationHours} giờ`)],
    [tr('Late cancellation', 'Hủy sau hạn'), fee(policy.lateFee)],
    [tr('No-show', 'Không đến'), fee(policy.noShowFee)],
    ...(modern ? [[tr('Online cancellation', 'Hủy trực tuyến'), tr('Before scheduled check-in only', 'Chỉ trước giờ nhận phòng dự kiến')], [tr('Room hold', 'Giữ phòng'), policy.code === 'FLEXIBLE' ? tr('Deposit: first night; full payment: entire stay', 'Cọc: đêm đầu; trả đủ: toàn kỳ lưu trú') : tr('Until scheduled check-out', 'Đến giờ trả phòng dự kiến')]] : []),
    [tr('Late arrival with notice', 'Đến muộn có báo trước'), modern ? tr('Contact reception before the guaranteed hold expires', 'Liên hệ lễ tân trước khi hết hạn giữ phòng') : policy.code === 'FLEXIBLE'
      ? tr('Room held for paid room nights', 'Giữ phòng theo số đêm đã thanh toán')
      : tr('Agree arrival before original check-out', 'Thỏa thuận giờ đến trước giờ trả phòng ban đầu')],
  ];

  return (
    <dl className="rate-policy-details">
      {rows.map(([label, value], index) => (
        <div className={`rate-policy-item ${index === rows.length - 1 ? 'rate-policy-item-wide' : ''}`} key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

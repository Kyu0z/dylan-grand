'use client';

import { useI18n } from '@/components/language-provider';
import type { RatePolicy } from '@/lib/live-data';

export function RatePolicyDetails({ policy }: { policy: RatePolicy }) {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => (locale === 'vi' ? vi : en);
  const fee = (rule: string) => {
    if (rule === 'FULL') return tr('Full room charge', 'Toàn bộ tiền phòng');
    if (rule === 'FIRST_NIGHT') return tr('Up to the first night', 'Tối đa tiền đêm đầu');
    if (rule === 'NONE') return tr('No fee', 'Không tính phí');
    return tr('See booking policy', 'Xem chính sách đặt phòng');
  };
  const rows = [
    [tr('Room discount', 'Giảm giá phòng'), policy.discountPercent > 0 ? `${policy.discountPercent}%` : tr('No discount', 'Không giảm giá')],
    [tr('Free cancellation', 'Hủy miễn phí'), policy.freeCancellationHours === null
      ? tr('Not available', 'Không áp dụng')
      : tr(`At least ${policy.freeCancellationHours} hours before check-in`, `Trước giờ nhận phòng ít nhất ${policy.freeCancellationHours} giờ`)],
    [tr('Late cancellation', 'Hủy sau hạn'), fee(policy.lateFee)],
    [tr('No-show', 'Không đến'), fee(policy.noShowFee)],
    [tr('Late arrival with notice', 'Đến muộn có báo trước'), policy.code === 'FLEXIBLE'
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

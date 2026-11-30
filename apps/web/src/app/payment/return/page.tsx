'use client';
import { LoadingRegion, Skeleton } from '@/components/skeleton';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/language-provider';
import { apiRequest } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-auth';
import { getGuestAccess } from '@/lib/live-data';
import { money } from '@/lib/data';
import { paymentReturnReference } from '@/lib/payment-return';

type PaymentResult = { code: string; bookingStatus: string; orderId: string; paymentStatus: string; amountVnd: number; expiresAt: string };

export default function PaymentReturnPage() {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const [result, setResult] = useState<PaymentResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true);
    setResult(null);
    const reference = paymentReturnReference();
    if (!reference) { setLoading(false); return; }
    const poll = async (attempt: number) => {
      try {
        const token = getCustomerToken();
        const lookupToken = getGuestAccess().find(x => x.code === reference.code)?.lookupToken;
        if (!token && !lookupToken) { if (active) setLoading(false); return; }
        const { data } = await apiRequest<PaymentResult>(`/payments/${encodeURIComponent(reference.code)}/status`, { method: 'POST', body: lookupToken ? { lookupToken } : {}, token, notifications: 'none' });
        if (!active) return;
        if (data.orderId !== reference.orderId) { setLoading(false); return; }
        setResult(data);
        if (data.paymentStatus === 'PENDING' && data.bookingStatus === 'PENDING' && attempt < 7 && new Date(data.expiresAt).getTime() > Date.now()) {
          timer = setTimeout(() => void poll(attempt + 1), 2500);
          return;
        }
        setLoading(false);
      } catch {
        if (active) setLoading(false);
      }
    };
    void poll(0);
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [refresh]);
  const confirmed = result?.paymentStatus === 'SUCCEEDED' && ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'].includes(result.bookingStatus);
  const review = result?.paymentStatus === 'REVIEW_REQUIRED';
  const pending = result?.paymentStatus === 'PENDING' && result.bookingStatus === 'PENDING';
  return <section className="container-site py-24">
    <div className="mx-auto max-w-2xl border border-line bg-paper p-8 text-center grid gap-6">
      <h1 className="font-display text-4xl">{confirmed ? tr('Reservation confirmed', 'Đặt phòng đã xác nhận') : review ? tr('Payment under review', 'Thanh toán đang được đối soát') : loading ? tr('Verifying your payment', 'Đang xác minh thanh toán') : tr('Check your payment', 'Kiểm tra thanh toán')}</h1>
      {loading && !result && <LoadingRegion className="grid justify-items-center gap-3"><Skeleton className="h-4 w-36" /><Skeleton className="h-8 w-48" /></LoadingRegion>}
      {result && <div className="grid gap-2" aria-live="polite"><strong>{result.code}</strong><p>{tr('Payment amount', 'Số tiền giao dịch')}: <strong>{money(result.amountVnd)}</strong></p></div>}
      <p className="body-copy" role="status">{confirmed ? tr('Your payment has been verified. View your reservation for the remaining balance and stay details.', 'Thanh toán đã được xác minh. Xem đặt phòng để kiểm tra số dư và thông tin lưu trú.') : review ? tr('Please contact reception before making another payment.', 'Vui lòng liên hệ lễ tân trước khi thực hiện thanh toán khác.') : loading ? tr('Please keep this page open while we check your payment.', 'Vui lòng giữ trang này trong khi hệ thống kiểm tra thanh toán.') : pending ? tr('Payment has not been confirmed yet. Check the status before retrying.', 'Thanh toán chưa được xác nhận. Hãy kiểm tra trạng thái trước khi thử lại.') : tr('Open your reservation to check the latest payment status.', 'Mở đặt phòng để kiểm tra trạng thái thanh toán mới nhất.')}</p>
      {!confirmed && <button type="button" disabled={loading} className="btn-outline" onClick={() => setRefresh(x => x + 1)}>{tr('Refresh payment status', 'Tải lại trạng thái thanh toán')}</button>}
      <Link href="/reservations" className="btn-primary">{tr('VIEW RESERVATION', 'XEM ĐẶT PHÒNG')}</Link>
    </div>
  </section>;
}

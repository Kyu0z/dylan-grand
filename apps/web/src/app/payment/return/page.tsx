'use client';
import Link from 'next/link';
import { useI18n } from '@/components/language-provider';
export default function PaymentReturnPage() {
  const { locale } = useI18n();
  const vi = locale === 'vi';
  return <section className="container-site py-24"><div className="mx-auto max-w-2xl border border-line bg-paper p-8 text-center grid gap-6"><h1 className="font-display text-4xl">{vi ? 'Kiểm tra thanh toán' : 'Check your payment'}</h1><p className="body-copy">{vi ? 'Bạn đã quay lại từ cổng thanh toán. Trạng thái chỉ được xác nhận sau khi máy chủ nhận và xác minh giao dịch. Mở đặt phòng của bạn để kiểm tra hoặc tải lại trạng thái.' : 'You have returned from the payment gateway. Your reservation is confirmed only after the server verifies the payment. Open your reservation and refresh its status.'}</p><Link href="/reservations" className="btn-primary">{vi ? 'XEM ĐẶT PHÒNG' : 'VIEW RESERVATION'}</Link></div></section>;
}

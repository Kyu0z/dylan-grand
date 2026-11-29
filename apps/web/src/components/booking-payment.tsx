'use client';
import { redirectToPayment } from '@/lib/payment-return';
import { useState } from 'react';
import { useI18n } from '@/components/language-provider';
import { apiRequest } from '@/lib/api-client';
import { getCustomerToken } from '@/lib/customer-auth';
import { money } from '@/lib/data';
import type { BookingRecord } from '@/lib/live-data';

export function BookingPayment({ booking, lookupToken, onRefresh }: { booking: BookingRecord; lookupToken?: string; onRefresh: () => Promise<void> }) {
  const { locale } = useI18n();
  const tr = (en: string, vi: string) => locale === 'vi' ? vi : en;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const order = booking.paymentOrder;
  if (!order) return null;
  const body = lookupToken ? { lookupToken } : {};
  const execute = async (outcome?: 'SUCCESS' | 'FAILURE') => {
    if (busy) return;
    setBusy(true); setFailed(false);
    try {
      const token = getCustomerToken();
      if (outcome) {
        await apiRequest(`/payments/${encodeURIComponent(booking.code)}/simulate`, { method: 'POST', body: { ...body, outcome }, token, notifications: 'errors' });
        setFailed(outcome === 'FAILURE');
        await onRefresh();
      } else {
        const { data } = await apiRequest<{ paymentUrl: string | null }>(`/payments/${encodeURIComponent(booking.code)}/start`, { method: 'POST', body, token, notifications: 'errors' });
        if (data.paymentUrl) redirectToPayment(data.paymentUrl, booking.code, order.id);
      }
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  return <div className="my-5 grid gap-4 border border-line bg-paper p-5 text-left">
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>{tr('Payment', 'Thanh toán')}</strong><span className="eyebrow">{order.provider === 'MOCK' ? 'MOCK · TEST ONLY' : 'VNPAY · SANDBOX'}</span></div>
    <p>{tr('Payment amount', 'Số tiền giao dịch')}: <strong>{money(order.amountVnd)}</strong></p>
    {booking.status === 'PENDING' && order.status === 'PENDING' ? <>
      <p className="body-copy">{tr('Your room is held until', 'Phòng được giữ đến')} {new Date(order.expiresAt).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })} (UTC+7). {tr('Payment must be verified before confirmation.', 'Cần xác minh thanh toán trước khi xác nhận.')}</p>
      {order.provider === 'MOCK' ? <div className="grid gap-2 sm:grid-cols-2"><button type="button" disabled={busy} className="btn-primary" onClick={() => void execute('SUCCESS')}>{tr('Simulate success', 'Giả lập thành công')}</button><button type="button" disabled={busy} className="btn-outline" onClick={() => void execute('FAILURE')}>{tr('Simulate failure', 'Giả lập thất bại')}</button></div> : <button type="button" disabled={busy} className="btn-primary" onClick={() => void execute()}>{tr('Continue to VNPAY', 'Tiếp tục đến VNPAY')}</button>}
    </> : <p className="body-copy">{order.status === 'REVIEW_REQUIRED' ? tr('Payment requires review by reception.', 'Lễ tân cần đối soát khoản thanh toán.') : tr('Check the current reservation and payment status below.', 'Kiểm tra trạng thái đặt phòng và thanh toán bên dưới.')}</p>}
    {failed && <p role="alert" className="body-copy">{tr('Payment was not completed. Refresh the status before retrying.', 'Chưa hoàn tất thanh toán. Tải lại trạng thái trước khi thử lại.')}</p>}
    <button className="btn-outline" type="button" disabled={busy} onClick={() => void onRefresh()}>{tr('Refresh payment status', 'Tải lại trạng thái thanh toán')}</button>
  </div>;
}

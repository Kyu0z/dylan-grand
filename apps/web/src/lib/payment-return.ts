// Store only a booking reference in this tab; authentication stays in the existing session.
export function redirectToPayment(url: string, bookingCode: string, orderId: string) {
  try {
    sessionStorage.setItem(`dgh-payment-return:${orderId}`, bookingCode);
  } catch { /* My Reservations remains available if storage is disabled. */ }
  window.location.assign(url);
}

export function paymentReturnReference(): { code: string; orderId: string } | null {
  try {
    const orderId = new URLSearchParams(window.location.search).get('vnp_TxnRef');
    if (!orderId || !/^[a-zA-Z0-9]{1,100}$/.test(orderId)) return null;
    const code = sessionStorage.getItem(`dgh-payment-return:${orderId}`);
    return code ? { code, orderId } : null;
  } catch { return null; }
}

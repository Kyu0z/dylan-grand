import { L, type Localized } from './domain';

export type FolioActionReason = Localized | undefined;
type FolioFields = Record<string, unknown>;

// These are presentation guards for fields returned by the existing folio API.
// The transaction-time validations in FinanceService remain authoritative.
export function folioAvailability(folio: FolioFields, refreshing = false, refreshFailed = false) {
  const status = String(folio.bookingStatus ?? '');
  const balance = Number(folio.balanceVnd ?? 0);
  const fresh: FolioActionReason = refreshFailed
    ? L('Refresh the folio before continuing.', 'Tải lại công nợ trước khi tiếp tục.')
    : refreshing ? L('Updating folio. Please check the latest balance.', 'Đang cập nhật công nợ. Kiểm tra số dư mới nhất.') : undefined;
  const mutation: FolioActionReason = fresh ?? (folio.arrivalMutationLocked === true
    ? L('Arrival hold expired. Review this booking in Front Desk.', 'Đã hết hạn giữ phòng. Kiểm tra đặt phòng tại Lễ tân.')
    : !['CONFIRMED', 'CHECKED_IN'].includes(status)
      ? L('Only confirmed or in-house reservations can be updated.', 'Chỉ áp dụng cho đặt phòng đã xác nhận hoặc đang lưu trú.')
      : undefined);
  const payment: FolioActionReason = fresh ?? (status === 'EXPIRED'
    ? L('This booking has expired.', 'Đặt phòng đã hết hạn.')
    : folio.arrivalMutationLocked === true
      ? L('Arrival hold expired. Review this booking in Front Desk.', 'Đã hết hạn giữ phòng. Kiểm tra đặt phòng tại Lễ tân.')
      : status === 'PENDING' && folio.paymentOrder
        ? L('An online payment must be verified first.', 'Cần xác minh thanh toán trực tuyến trước.')
        : status === 'PENDING' && folio.manualHoldInitialPaymentValid === false
          ? L('Initial payment terms require review.', 'Cần kiểm tra điều khoản thanh toán ban đầu.')
          : status === 'PENDING' && typeof folio.initialPaymentShortfallVnd === 'number' && folio.initialPaymentShortfallVnd <= 0
            ? L('Initial payment already received. Review the legacy hold.', 'Đã nhận khoản thanh toán ban đầu. Cần kiểm tra giữ chỗ cũ.')
            : balance <= 0
              ? balance < 0 ? L('There is an amount to refund, not collect.', 'Có khoản cần hoàn, không còn khoản cần thu.') : L('No outstanding balance.', 'Không còn số dư cần thu.')
              : folio.arrivalPaymentLocked === true
                ? L('Remaining balance is due at check-out.', 'Số dư được thu khi trả phòng.')
                : undefined);
  const refund = fresh ?? (folio.refundInProgress === true ? L('Existing refund requires reconciliation.', 'Yêu cầu hoàn tiền trước đó cần đối soát.') : typeof folio.refundLimitVnd === 'number' && folio.refundLimitVnd <= 0 ? L('No refundable amount through the original payment source.', 'Không còn khoản có thể hoàn qua nguồn thanh toán gốc.') : undefined);
  return { payment, mutation, refund, balance };
}

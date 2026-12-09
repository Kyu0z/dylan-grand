import { L } from '../lib/domain';

export type CleaningStatus = 'DIRTY' | 'CLEAN' | 'INSPECTED';

export function housekeepingActions(status: unknown, role: unknown): CleaningStatus[] {
  const manager = role === 'ADMIN' || role === 'MANAGER';
  if (!manager && role !== 'HOUSEKEEPING') return [];
  if (status === 'DIRTY') return ['CLEAN'];
  if (status === 'INSPECTED') return ['DIRTY'];
  if (status === 'CLEAN' && manager) return ['INSPECTED', 'DIRTY'];
  return [];
}

export function housekeepingActionLabel(from: unknown, to: CleaningStatus) {
  if (to === 'CLEAN') return L('Complete cleaning', 'Hoàn tất dọn phòng');
  if (to === 'INSPECTED') return L('Confirm inspection', 'Xác nhận kiểm tra');
  return from === 'CLEAN'
    ? L('Request re-cleaning', 'Yêu cầu dọn lại')
    : L('Mark as dirty', 'Đánh dấu cần dọn');
}

export function housekeepingActionDetail(number: string, from: unknown, to: CleaningStatus) {
  if (to === 'CLEAN') {
    return L(
      `Confirm cleaning is complete for room ${number}? It will await inspection.`,
      `Xác nhận đã dọn xong phòng ${number}? Phòng sẽ chờ kiểm tra.`,
    );
  }
  if (to === 'INSPECTED') {
    return L(
      `Confirm room ${number} has passed the cleaning inspection?`,
      `Xác nhận phòng ${number} đã đạt yêu cầu kiểm tra vệ sinh?`,
    );
  }
  return from === 'CLEAN'
    ? L(`Request re-cleaning for room ${number}?`, `Yêu cầu dọn lại phòng ${number}?`)
    : L(`Mark room ${number} as needing cleaning?`, `Đánh dấu phòng ${number} cần dọn?`);
}

export function housekeepingStatusLabel(status: unknown) {
  if (status === 'DIRTY') return L('Dirty', 'Cần dọn');
  if (status === 'CLEAN') return L('Clean · awaiting inspection', 'Đã dọn · Chờ kiểm tra');
  if (status === 'INSPECTED') return L('Inspected', 'Đã kiểm tra');
  return L('Unknown', 'Không xác định');
}

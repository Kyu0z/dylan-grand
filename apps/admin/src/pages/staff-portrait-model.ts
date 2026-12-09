import { L, nav } from '../lib/domain';
import { canAccess, manageableRoles, roles, type StaffAccount, type StaffRole } from '../lib/staff-access';
import { housekeepingActions } from './housekeeping-workflow';

export type AccountStatus = 'active' | 'pending' | 'locked';
export type RoleFilter = StaffRole | 'all';
export type StatusFilter = AccountStatus | 'all';

export const rolePortrait = {
  ADMIN: { icon: 'shield', description: L('System administration', 'Quản trị toàn hệ thống') },
  MANAGER: { icon: 'key', description: L('Hotel operations', 'Điều hành khách sạn') },
  RECEPTIONIST: { icon: 'bell', description: L('Front desk operations', 'Vận hành tiền sảnh') },
  HOUSEKEEPING: { icon: 'sparkles', description: L('Room cleaning and preparation', 'Vệ sinh và chuẩn bị phòng') },
} as const;

export const accountLabels = {
  active: L('Active', 'Hoạt động'),
  pending: L('Pending activation', 'Chờ kích hoạt'),
  locked: L('Locked', 'Đã khóa'),
};

export function accountStatus(account: StaffAccount): AccountStatus {
  if (account.pendingActivation) return 'pending';
  return account.isActive ? 'active' : 'locked';
}

export function visibleStaff(staff: StaffAccount[], actor: StaffRole) {
  return staff.filter((account) => manageableRoles(actor).includes(account.role));
}

export function mayManage(actor: Pick<StaffAccount, 'id' | 'role'>, account: StaffAccount) {
  return actor.id !== account.id && manageableRoles(actor.role).includes(account.role);
}

export function staffCounts(staff: StaffAccount[]) {
  const counts = { all: staff.length, active: 0, pending: 0, locked: 0 };
  for (const account of staff) counts[accountStatus(account)] += 1;
  return counts;
}

export function filterStaff(staff: StaffAccount[], search: string, role: RoleFilter, status: StatusFilter) {
  const query = search.trim().toLowerCase();
  return staff.filter((account) =>
    (role === 'all' || role === account.role) &&
    (status === 'all' || status === accountStatus(account)) &&
    `${account.fullName ?? ''} ${account.email}`.toLowerCase().includes(query),
  );
}

export function initials(name: string) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((word) => Array.from(word)[0]).join('').toUpperCase() || '—';
}

// Module visibility and sensitive actions are separate capabilities.
// Derive both from the existing access rules; the API remains authoritative.
export function roleCapabilities(role: StaffRole) {
  const modules = nav.filter((entry) => canAccess(role, entry.path))
    .map((entry) => ({ key: entry.path, label: entry.label }));
  const staff = manageableRoles(role);
  return [
    ...modules,
    ...roles.filter((target) => staff.includes(target)).map((target) => ({
      key: `manage:${target}`,
      label: {
        ADMIN: L('Manage administrators', 'Quản lý quản trị viên'),
        MANAGER: L('Manage managers', 'Quản lý tài khoản quản lý'),
        RECEPTIONIST: L('Manage receptionists', 'Quản lý lễ tân'),
        HOUSEKEEPING: L('Manage housekeeping staff', 'Quản lý nhân viên buồng phòng'),
      }[target],
    })),
    ...(housekeepingActions('DIRTY', role).includes('CLEAN')
      ? [{ key: 'clean', label: L('Complete room cleaning', 'Hoàn tất dọn phòng') }] : []),
    ...(housekeepingActions('INSPECTED', role).includes('DIRTY')
      ? [{ key: 'dirty', label: L('Mark rooms as dirty', 'Đánh dấu phòng cần dọn') }] : []),
    ...(housekeepingActions('CLEAN', role).includes('INSPECTED')
      ? [{ key: 'inspect', label: L('Confirm room inspection', 'Xác nhận kiểm tra phòng') }] : []),
    ...(housekeepingActions('CLEAN', role).includes('DIRTY')
      ? [{ key: 'reclean', label: L('Request re-cleaning', 'Yêu cầu dọn lại') }] : []),
  ];
}

export function accessChanges(from: StaffRole, to: StaffRole) {
  const before = roleCapabilities(from);
  const after = roleCapabilities(to);
  return {
    added: after.filter((item) => !before.some((old) => old.key === item.key)),
    removed: before.filter((item) => !after.some((next) => next.key === item.key)),
  };
}

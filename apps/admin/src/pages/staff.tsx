import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingRegion, Skeleton } from '../components/skeleton';
import { Badge, Button, Card, Empty, Icon, Modal, NativeSelect, PageHeader, SearchBox } from '../components/ui';
import { LedgerPagination } from '../components/ledger-pagination';
import { L } from '../lib/domain';
import { pageMeta } from '../lib/pagination';
import { useLocale } from '../lib/locale';
import { manageableRoles, roleNames, useAdminAuth, type StaffAccount, type StaffRole } from '../lib/admin-auth';
import { accountLabels, accountStatus, filterStaff, mayManage, rolePortrait, staffCounts, visibleStaff, type RoleFilter, type StatusFilter } from './staff-portrait-model';
import { StaffAvatar, StaffInviteEditor, StaffRoleEditor } from './staff-portrait-editor';
import './staff-portrait.css';

const metrics = [
  { key: 'all', label: L('Team members', 'Nhân viên'), icon: 'users' },
  { key: 'active', label: L('Active accounts', 'Tài khoản hoạt động'), icon: 'shield' },
  { key: 'pending', label: L('Pending activation', 'Chờ kích hoạt'), icon: 'mail' },
  { key: 'locked', label: L('Locked accounts', 'Đã khóa'), icon: 'lock' },
] as const;

type Confirmation = { account: StaffAccount; action: 'resend' | 'lock' | 'unlock' };
const confirmLabels = {
  resend: L('Resend invitation', 'Gửi lại thư mời'),
  lock: L('Disable account', 'Khóa tài khoản'),
  unlock: L('Enable account', 'Mở khóa tài khoản'),
};

export function StaffPage() {
  const { user } = useAdminAuth();
  if (!user || !manageableRoles(user.role).length) return null;
  return <StaffContent key={`${user.id}:${user.role}`} actor={user} />;
}

function StaffContent({ actor }: { actor: StaffAccount }) {
  const { t, language } = useLocale();
  const { api } = useAdminAuth();
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [invite, setInvite] = useState(false);
  const [selected, setSelected] = useState<StaffAccount | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const requestId = useRef(0);
  const mutationLock = useRef(false);
  const permitted = manageableRoles(actor.role);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const result = await api<StaffAccount[]>('/admin/staff');
      if (requestId.current === id) {
        setStaff(result);
        setFailed(false);
      }
    } catch {
      if (requestId.current === id) setFailed(true);
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    if (mutationLock.current || loading || failed) return;
    mutationLock.current = true;
    setBusy(true);
    try {
      await fn();
      await load();
    } catch {
      // API provider displays the translated error toast.
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const scoped = visibleStaff(staff, actor.role);
  const counts = staffCounts(scoped);
  const filtered = filterStaff(scoped, search, roleFilter, statusFilter);
  const meta = pageMeta(filtered.length, page, pageSize);
  const visible = filtered.slice((meta.page - 1) * pageSize, meta.page * pageSize);
  const ready = !loading && !failed;
  const disabled = busy || !ready;

  useEffect(() => {
    if (page !== meta.page) setPage(meta.page);
  }, [page, meta.page]);

  const chooseRole = (role: RoleFilter) => { setRoleFilter(role); setPage(1); };
  const chooseStatus = (status: StatusFilter) => { setStatusFilter(status); setPage(1); };
  const clear = () => { setSearch(''); setRoleFilter('all'); setStatusFilter('all'); setPage(1); };
  const count = (value: number) => loading ? <Skeleton className="skeleton-value" /> : failed ? '—' : value;

  const create = (name: string, email: string, role: StaffRole) => {
    if (!permitted.includes(role)) return;
    void run(async () => {
      await api('/admin/staff', { method: 'POST', body: { fullName: name, email, role, locale: language } });
      setInvite(false);
      clear();
    });
  };

  const changeRole = (role: StaffRole) => {
    if (!selected || !mayManage(actor, selected) || role === selected.role || !permitted.includes(role)) return;
    void run(async () => {
      await api(`/admin/staff/${selected.id}/role`, { method: 'PATCH', body: { role } });
      setSelected(null);
    });
  };

  const confirm = () => {
    if (!confirmation || !mayManage(actor, confirmation.account)) return;
    const { account, action } = confirmation;
    void run(async () => {
      if (action === 'resend') {
        await api(`/admin/staff/${account.id}/resend-invitation`, { method: 'POST', body: { locale: language } });
      } else {
        await api(`/admin/staff/${account.id}/active`, { method: 'PATCH', body: { isActive: action === 'unlock' } });
      }
      setConfirmation(null);
    });
  };

  return <div className="page-stack sp-page">
    <PageHeader title={t(L('Staff & roles', 'Nhân sự & vai trò'))}
      description={t(L('Manage staff accounts and access permissions.', 'Quản lý tài khoản nhân viên và quyền truy cập.'))}
      action={<Button icon="plus" disabled={disabled} onClick={() => setInvite(true)}>{t(L('Add staff member', 'Thêm nhân viên'))}</Button>} />
    <div className="sp-metrics" aria-label={t(L('Account status filters', 'Lọc trạng thái tài khoản'))}>
      {metrics.map((item) => <button key={item.key} type="button" className={`sp-metric sp-${item.key}${statusFilter === item.key ? ' is-selected' : ''}`}
        aria-pressed={statusFilter === item.key} disabled={disabled} onClick={() => chooseStatus(item.key)}>
        <span className="sp-metric-top"><span>{t(item.label)}</span><span className="sp-metric-icon"><Icon name={item.icon} size={20} /></span></span>
        <strong>{count(counts[item.key])}</strong>
      </button>)}
    </div>
    <div className="sp-directory">
      <aside className="panel sp-rail">
        <span className="sp-kicker">{t(L('Role directory', 'Danh mục vai trò'))}</span>
        <h2>{t(L('Staff roles', 'Vai trò nhân sự'))}</h2>
        <div className="sp-role-nav">
          {(['all', ...permitted] as RoleFilter[]).map((role) => <button key={role} type="button" disabled={disabled}
            aria-pressed={roleFilter === role} className={roleFilter === role ? 'is-selected' : ''} onClick={() => chooseRole(role)}>
            <Icon name={role === 'all' ? 'users' : rolePortrait[role].icon} />
            <span>{t(role === 'all' ? L('All roles', 'Tất cả vai trò') : roleNames[role])}</span>
            <strong>{count(role === 'all' ? scoped.length : scoped.filter((account) => account.role === role).length)}</strong>
          </button>)}
        </div>
        <div className="sp-management">
          <Icon name="shield" size={24} /><span className="sp-kicker">{t(L('Management scope', 'Phạm vi quản lý'))}</span>
          <strong>{t(roleNames[actor.role])}</strong>
          <p>{t(actor.role === 'ADMIN' ? L('Manage all staff roles.', 'Quản lý tất cả vai trò nhân sự.') : L('Manage receptionists and housekeeping staff.', 'Quản lý tài khoản lễ tân và buồng phòng.'))}</p>
          <small>{t(L('Access is assigned by role, not individually.', 'Quyền truy cập được xác định theo vai trò.'))}</small>
        </div>
      </aside>
      <Card className="sp-list-panel" title={t(L('Team directory', 'Danh sách nhân sự'))}
        action={<Button icon="refresh" variant="secondary" disabled={busy || loading} onClick={() => void load()}>{t(L('Refresh', 'Tải lại'))}</Button>}>
        <div className="sp-toolbar">
          <SearchBox value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder={t(L('Search name or email…', 'Tìm tên hoặc email…'))} />
          <NativeSelect label={t(L('Account status', 'Trạng thái tài khoản'))} value={statusFilter} disabled={disabled}
            choices={metrics.map((item) => ({ value: item.key, label: t(item.key === 'all' ? L('All statuses', 'Tất cả trạng thái') : accountLabels[item.key]) }))}
            onChange={(event) => chooseStatus(event.target.value as StatusFilter)} />
          <Button variant="secondary" disabled={disabled} onClick={clear}>{t(L('Clear filters', 'Bỏ lọc'))}</Button>
        </div>
        {loading ? <LoadingRegion><div className="sp-list">{Array.from({ length: 3 }, (_, index) => <div key={index} className="sp-skeleton-row"><Skeleton className="sp-skeleton-avatar" width="42px" /><Skeleton className="sp-skeleton-content" width="100%" /></div>)}</div></LoadingRegion>
          : failed ? <p role="alert" className="sp-note">{t(L('Unable to load staff. Please retry.', 'Không thể tải danh sách nhân viên. Vui lòng thử lại.'))}</p>
            : <>
              <div className="sp-list" role="list" aria-label={t(L('Staff accounts', 'Tài khoản nhân viên'))}>
                <div className="sp-list-head" aria-hidden="true"><span>{t(L('Staff member', 'Nhân viên'))}</span><span>{t(L('Role', 'Vai trò'))}</span><span>{t(L('Account', 'Tài khoản'))}</span><span>{t(L('Actions', 'Thao tác'))}</span></div>
                {visible.map((account) => {
                  const status = accountStatus(account);
                  return <article className="sp-staff-row" role="listitem" key={account.id}>
                    <div className="sp-member"><StaffAvatar name={account.fullName || account.email} /><div><strong>{account.fullName || account.email}</strong><small>{account.email}</small></div></div>
                    <div className="sp-role-label"><Icon name={rolePortrait[account.role].icon} size={18} /><span>{t(roleNames[account.role])}</span></div>
                    <div><Badge tone={status === 'active' ? 'success' : status === 'pending' ? 'warning' : 'danger'}>{t(accountLabels[status])}</Badge></div>
                    <div className="sp-actions">
                      {mayManage(actor, account) ? <>
                        <Button icon="edit" variant="secondary" disabled={disabled} onClick={() => setSelected(account)}>{t(L('Change role', 'Đổi vai trò'))}</Button>
                        <Button icon={status === 'pending' ? 'mail' : status === 'active' ? 'lock' : 'key'} variant={status === 'active' ? 'danger' : 'secondary'} disabled={disabled}
                          onClick={() => setConfirmation({ account, action: status === 'pending' ? 'resend' : status === 'active' ? 'lock' : 'unlock' })}>
                          {t(status === 'pending' ? confirmLabels.resend : status === 'active' ? L('Disable', 'Khóa') : L('Enable', 'Mở khóa'))}
                        </Button>
                      </> : <small>{t(account.id === actor.id ? L('Your account', 'Tài khoản của bạn') : L('No available actions', 'Không có thao tác'))}</small>}
                    </div>
                  </article>;
                })}
                {!visible.length && <Empty message={t(L('No staff accounts found.', 'Không tìm thấy nhân viên.'))} />}
              </div>
              <LedgerPagination {...meta} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
            </>}
      </Card>
    </div>
    {invite && <StaffInviteEditor permitted={permitted} busy={disabled} onClose={() => { if (!busy) setInvite(false); }} onSave={create} />}
    {selected && <StaffRoleEditor key={selected.id} account={selected} permitted={permitted} busy={disabled} onClose={() => { if (!busy) setSelected(null); }} onSave={changeRole} />}
    {confirmation && <Modal title={t(confirmLabels[confirmation.action])} onClose={() => { if (!busy) setConfirmation(null); }}
      footer={<><Button variant="ghost" disabled={busy} onClick={() => setConfirmation(null)}>{t(L('Cancel', 'Hủy'))}</Button><Button variant={confirmation.action === 'lock' ? 'danger' : 'primary'} disabled={disabled} icon={confirmation.action === 'resend' ? 'mail' : 'check'} onClick={confirm}>{t(L('Confirm', 'Xác nhận'))}</Button></>}>
      <div className="sp-confirm">
        <div className="sp-member"><StaffAvatar name={confirmation.account.fullName || confirmation.account.email} /><div><strong>{confirmation.account.fullName || confirmation.account.email}</strong><small>{confirmation.account.email}</small></div></div>
        <p>{t(confirmation.action === 'resend' ? L('Send a new activation link to this employee? Previous invitation links will no longer work.', 'Gửi liên kết kích hoạt mới cho nhân viên này? Liên kết mời trước đó sẽ không còn hiệu lực.') : confirmation.action === 'lock' ? L('Disable this account and invalidate its existing sessions?', 'Khóa tài khoản này và vô hiệu hóa các phiên đăng nhập hiện tại?') : L('Restore access to this account?', 'Khôi phục quyền truy cập cho tài khoản này?'))}</p>
      </div>
    </Modal>}
  </div>;
}

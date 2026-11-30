import { Skeleton, LoadingRegion, TableSkeleton } from '../components/skeleton';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Metric, Modal, NativeSelect, PageHeader, SearchBox, SimpleTable, TablePaginationScope, TextInput } from '../components/ui';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { manageableRoles, roleNames, useAdminAuth, type StaffAccount, type StaffRole } from '../lib/admin-auth';
export function StaffPage() {
  return <TablePaginationScope><StaffContent /></TablePaginationScope>;
}
function StaffContent() {
  const { t, language } = useLocale(); const { user, api } = useAdminAuth();
  const [staff, setStaff] = useState<StaffAccount[]>([]); const [loading, setLoading] = useState(true); const [failed, setFailed] = useState(false); const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState(''); const [open, setOpen] = useState(false); const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [role, setRole] = useState<StaffRole>('RECEPTIONIST'); const [selected, setSelected] = useState<StaffAccount | null>(null);
  const permitted = manageableRoles(user!.role);
  const load = useCallback(async () => { setLoading(true); try { setStaff(await api<StaffAccount[]>('/admin/staff')); setFailed(false); } catch { setFailed(true); } finally { setLoading(false); } }, [api]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await fn(); await load(); } catch {/* toast */ } finally { setBusy(false); } };
  const create = (e: FormEvent) => { e.preventDefault(); void run(async () => { await api('/admin/staff', { method: 'POST', body: { fullName: name.trim(), email: email.trim(), role, locale: language } }); setOpen(false); setName(''); setEmail(''); }); };
  return <div className="page-stack"><PageHeader title={t(L('Staff & roles', 'Nhân sự & vai trò'))} description={t(L('Manage staff accounts and access permissions.', 'Quản lý tài khoản nhân viên và quyền truy cập.'))} action={<Button icon="plus" disabled={busy} onClick={() => { setRole('RECEPTIONIST'); setOpen(true); }}>{t(L('Add staff member', 'Thêm nhân viên'))}</Button>} />
    <div className="metric-grid three"><Metric label={t(L('Team members', 'Nhân viên'))} value={loading ? <Skeleton className="skeleton-value" /> : failed ? '—' : staff.length} icon="users" /><Metric label={t(L('Active accounts', 'Tài khoản hoạt động'))} value={loading ? <Skeleton className="skeleton-value" /> : failed ? '—' : staff.filter(s => s.isActive && !s.pendingActivation).length} icon="check" /><Metric label={t(L('Pending activation', 'Chờ kích hoạt'))} value={loading ? <Skeleton className="skeleton-value" /> : failed ? '—' : staff.filter(s => s.pendingActivation).length} icon="mail" /></div>
    <Card title={t(L('Team directory', 'Danh sách nhân sự'))} action={<Button variant="secondary" disabled={loading} onClick={() => void load()}>{t(L('Refresh', 'Tải lại'))}</Button>}><div className="table-toolbar"><SearchBox value={search} onChange={setSearch} placeholder={t(L('Search a team member…', 'Tìm nhân viên…'))} /></div>{loading ? <LoadingRegion><TableSkeleton columns={[{ key: 'member', title: t(L('Staff member', 'Nhân viên')) }, { key: 'role', title: t(L('Role', 'Vai trò')) }, { key: 'status', title: t(L('Account', 'Tài khoản')) }, { key: 'actions', title: t(L('Actions', 'Thao tác')) }]} /></LoadingRegion> : failed ? <p>{t(L('Unable to load staff. Please retry.', 'Không thể tải danh sách nhân viên. Vui lòng thử lại.'))}</p> : <SimpleTable<StaffAccount>
      rows={staff.filter(s => `${s.fullName ?? ''} ${s.email}`.toLowerCase().includes(search.toLowerCase()))}
      resetKey={search} pinnedFirst empty={t(L('No staff accounts found.', 'Chưa có tài khoản nhân viên.'))}
      columns={[
        { key: 'member', title: t(L('Staff member', 'Nhân viên')), render: s => <><strong>{s.fullName || s.email}</strong><small className="table-subtext">{s.email}</small></> },
        { key: 'role', title: t(L('Role', 'Vai trò')), render: s => <Badge>{t(roleNames[s.role])}</Badge> },
        { key: 'status', title: t(L('Account', 'Tài khoản')), render: s => <Badge tone={s.pendingActivation ? 'warning' : s.isActive ? 'success' : 'neutral'}>{t(s.pendingActivation ? L('Pending activation', 'Chờ kích hoạt') : s.isActive ? L('Active', 'Hoạt động') : L('Inactive', 'Đã khóa'))}</Badge> },
        {
          key: 'actions', title: t(L('Actions', 'Thao tác')), render: s => <div className="staff-actions">{s.id !== user?.id && permitted.includes(s.role) && <>
            <Button variant="secondary" disabled={busy} onClick={() => { setSelected(s); setRole(s.role); }}>{t(L('Change role', 'Đổi vai trò'))}</Button>
            {s.pendingActivation ? <Button variant="secondary" disabled={busy} onClick={() => void run(() => api(`/admin/staff/${s.id}/resend-invitation`, { method: 'POST', body: { locale: language } }))}>{t(L('Resend invitation', 'Gửi lại thư mời'))}</Button> : <Button variant={s.isActive ? 'danger' : 'secondary'} disabled={busy} onClick={() => { if (window.confirm(t(s.isActive ? L('Disable this account?', 'Khóa tài khoản này?') : L('Enable this account?', 'Mở khóa tài khoản này?')))) void run(() => api(`/admin/staff/${s.id}/active`, { method: 'PATCH', body: { isActive: !s.isActive } })); }}>{t(s.isActive ? L('Disable', 'Khóa') : L('Enable', 'Mở khóa'))}</Button>}
          </>}</div>
        },
      ]} />}</Card>
    <Card title={t(L('Role overview', 'Tổng quan vai trò'))}><div className="role-grid">{permitted.map(r => <div key={r} className="role-card"><strong>{t(roleNames[r])}</strong><span>{loading ? <Skeleton width="55px" /> : failed ? '—' : staff.filter(s => s.role === r).length}</span></div>)}</div></Card>
    {open && <Modal title={t(L('Invite staff member', 'Mời nhân viên'))} onClose={() => { if (!busy) setOpen(false); }} footer={<><Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>{t(L('Cancel', 'Hủy'))}</Button><Button type="submit" form="staff-invite-form" disabled={busy}>{t(L('Send invitation', 'Gửi thư mời'))}</Button></>}><form id="staff-invite-form" className="stack-fields" onSubmit={create}><TextInput label={t(L('Full name', 'Họ tên'))} value={name} onChange={e => setName(e.target.value)} required maxLength={120} /><TextInput label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={180} /><NativeSelect label={t(L('Role', 'Vai trò'))} value={role} onChange={e => setRole(e.target.value as StaffRole)} choices={permitted.map(r => ({ value: r, label: t(roleNames[r]) }))} /><p>{t(L('The employee will set their own password using an invitation link valid for 24 hours.', 'Nhân viên tự đặt mật khẩu qua liên kết mời có hiệu lực 24 giờ.'))}</p></form></Modal>}
    {selected && <Modal title={t(L('Change staff role', 'Đổi vai trò nhân viên'))} onClose={() => { if (!busy) setSelected(null); }} footer={<><Button variant="ghost" disabled={busy} onClick={() => setSelected(null)}>{t(L('Cancel', 'Hủy'))}</Button><Button disabled={busy} onClick={() => void run(async () => { await api(`/admin/staff/${selected.id}/role`, { method: 'PATCH', body: { role } }); setSelected(null); })}>{t(L('Save changes', 'Lưu thay đổi'))}</Button></>}><div className="stack-fields"><strong>{selected.fullName || selected.email}</strong><NativeSelect label={t(L('Role', 'Vai trò'))} value={role} onChange={e => setRole(e.target.value as StaffRole)} choices={permitted.map(r => ({ value: r, label: t(roleNames[r]) }))} /></div></Modal>}
  </div>;
}

import { useState, type FormEvent } from 'react';
import { Badge, Button, Icon, Modal, TextInput } from '../components/ui';
import { L } from '../lib/domain';
import { useLocale } from '../lib/locale';
import { roleNames, type StaffAccount, type StaffRole } from '../lib/staff-access';
import { accessChanges, initials, roleCapabilities, rolePortrait } from './staff-portrait-model';

type CommonProps = { permitted: StaffRole[]; busy: boolean; onClose: () => void };

function RoleChoices({ permitted, value, onChange, busy }: {
  permitted: StaffRole[];
  value: StaffRole;
  onChange: (role: StaffRole) => void;
  busy: boolean;
}) {
  const { t } = useLocale();
  return <fieldset className="sp-role-fieldset" disabled={busy}>
    <legend className="sp-kicker">{t(L('02 / Select role', '02 / Chọn vai trò'))}</legend>
    <div className="sp-role-choices">
      {permitted.map((role) => <button key={role} type="button" aria-pressed={role === value}
        className={`sp-role-choice${role === value ? ' is-selected' : ''}`} onClick={() => onChange(role)}>
        <span className="sp-choice-top"><Icon name={rolePortrait[role].icon} size={22} />
          <span className="sp-choice-mark">{role === value && <Icon name="check" size={14} />}</span>
        </span>
        <strong>{t(roleNames[role])}</strong>
        <small>{t(rolePortrait[role].description)}</small>
      </button>)}
    </div>
  </fieldset>;
}

export function StaffAvatar({ name }: { name: string }) {
  return <span className="sp-avatar" aria-hidden="true">{initials(name)}</span>;
}

function Passport({ name, email, role, invitation }: {
  name: string; email: string; role: StaffRole; invitation: boolean;
}) {
  const { t } = useLocale();
  const capabilities = roleCapabilities(role);
  const modules = capabilities.filter((item) => item.key.startsWith('/'));
  const actions = capabilities.filter((item) => !item.key.startsWith('/'));
  return <aside className="sp-passport">
    <span className="sp-kicker">{t(L('Access passport / Preview', 'Hồ sơ truy cập / Xem trước'))}</span>
    <div className="sp-passport-identity">
      <StaffAvatar name={name} />
      <strong>{name.trim() || t(L('New staff member', 'Nhân viên mới'))}</strong>
      <small>{email.trim() || 'name@example.com'}</small>
    </div>
    <div className="sp-passport-role"><Icon name={rolePortrait[role].icon} size={23} /><div><strong>{t(roleNames[role])}</strong><small>{t(rolePortrait[role].description)}</small></div></div>
    <div className="sp-scope">
      <strong>{t(L('Accessible modules', 'Module có quyền truy cập'))} · {modules.length}</strong>
      <div className="sp-module-tags">{modules.map((item) => <span key={item.key}>{t(item.label)}</span>)}</div>
      {actions.length > 0 && <><strong>{t(L('Selected operational permissions', 'Quyền nghiệp vụ tiêu biểu'))}</strong>
        {actions.map((item) => <div className="sp-scope-line" key={item.key}><Icon name="check" size={14} /><span>{t(item.label)}</span></div>)}</>}
      {role === 'HOUSEKEEPING' && <small>{t(L('Inspection requires a manager or administrator.', 'Nghiệm thu do quản lý hoặc quản trị viên thực hiện.'))}</small>}
      {role === 'RECEPTIONIST' && <small>{t(L('Housekeeping is read-only.', 'Buồng phòng chỉ có quyền xem.'))}</small>}
    </div>
    <div className="sp-passport-foot">
      {invitation && <Badge tone="warning">{t(L('Pending activation', 'Chờ kích hoạt'))}</Badge>}
      <small>{t(L('Module access is a summary; the server enforces action permissions.', 'Đây là tóm tắt quyền truy cập; máy chủ kiểm soát quyền thao tác thực tế.'))}</small>
    </div>
  </aside>;
}

export function StaffInviteEditor({ permitted, busy, onClose, onSave }: CommonProps & {
  onSave: (name: string, email: string, role: StaffRole) => void;
}) {
  const { t } = useLocale();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('RECEPTIONIST');
  const valid = !!name.trim() && !!email.trim() && permitted.includes(role);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy && valid) onSave(name.trim(), email.trim(), role);
  };
  return <Modal width="lg" title={t(L('Invite staff member', 'Mời nhân viên'))} onClose={onClose}
    footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>{t(L('Cancel', 'Hủy'))}</Button>
      <Button icon="mail" type="submit" form="staff-invite-form" disabled={busy || !valid}>{t(L('Send invitation', 'Gửi thư mời'))}</Button></>}>
    <form id="staff-invite-form" className="sp-editor" onSubmit={submit}>
      <div className="sp-editor-fields">
        <span className="sp-kicker">{t(L('01 / Staff information', '01 / Thông tin nhân viên'))}</span>
        <TextInput label={t(L('Full name', 'Họ tên'))} value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} disabled={busy} />
        <TextInput label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={180} disabled={busy} />
        <RoleChoices permitted={permitted} value={role} onChange={setRole} busy={busy} />
        <p className="sp-note"><Icon name="mail" /><span>{t(L('The employee will set their own password using an invitation link valid for 24 hours.', 'Nhân viên tự đặt mật khẩu qua liên kết mời có hiệu lực 24 giờ.'))}</span></p>
      </div>
      <Passport name={name} email={email} role={role} invitation />
    </form>
  </Modal>;
}

export function StaffRoleEditor({ account, permitted, busy, onClose, onSave }: CommonProps & {
  account: StaffAccount; onSave: (role: StaffRole) => void;
}) {
  const { t } = useLocale();
  const [role, setRole] = useState(account.role);
  const changes = accessChanges(account.role, role);
  const valid = role !== account.role && permitted.includes(role);
  return <Modal width="lg" title={t(L('Change staff role', 'Đổi vai trò nhân viên'))} onClose={onClose}
    footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>{t(L('Cancel', 'Hủy'))}</Button>
      <Button icon="check" disabled={busy || !valid} onClick={() => { if (!busy && valid) onSave(role); }}>{t(L('Save changes', 'Lưu thay đổi'))}</Button></>}>
    <div className="sp-editor">
      <div className="sp-editor-fields">
        <div className="sp-member"><StaffAvatar name={account.fullName || account.email} /><div><strong>{account.fullName || account.email}</strong><small>{account.email}</small></div></div>
        <div className="sp-role-comparison">
          {[account.role, role].map((value, index) => <div key={index} className={`sp-comparison-card${index ? ' is-selected' : ''}`}>
            <small>{t(index ? L('New role', 'Vai trò mới') : L('Current role', 'Vai trò hiện tại'))}</small>
            <Icon name={rolePortrait[value].icon} size={22} /><strong>{t(roleNames[value])}</strong>
          </div>)}
        </div>
        <RoleChoices permitted={permitted} value={role} onChange={setRole} busy={busy} />
        <div className="sp-access-diff">
          <strong>{t(L('Access changes', 'Thay đổi quyền truy cập'))}</strong>
          {!changes.added.length && !changes.removed.length && <small>{t(L('No changes selected.', 'Chưa chọn thay đổi.'))}</small>}
          {changes.added.map((item) => <div key={item.key} className="sp-diff-add"><Icon name="plus" size={14} /><span>{t(item.label)}</span></div>)}
          {changes.removed.map((item) => <div key={item.key} className="sp-diff-remove"><Icon name="close" size={14} /><span>{t(item.label)}</span></div>)}
          <small>{t(L('Summary of module access and selected actions, not an exhaustive permission matrix.', 'Tóm tắt quyền module và một số thao tác, không phải toàn bộ ma trận quyền.'))}</small>
        </div>
        <p className="sp-note"><Icon name="info" /><span>{t(L('Existing sign-in sessions will be invalidated after the role changes.', 'Phiên đăng nhập hiện tại sẽ bị vô hiệu hóa sau khi đổi vai trò.'))}</span></p>
      </div>
      <Passport name={account.fullName || account.email} email={account.email} role={role} invitation={false} />
    </div>
  </Modal>;
}

import { supabase } from '../../supabase.js';
import { escapeHtml, notify, showError, renderTable } from './ui.js';
import { ROLE_LABELS } from './auth.js';

let users = [];
let currentUserId = '';
let canManageUsers = () => false;
let canManagePermissions = () => false;

export function setCurrentUserId(id) { currentUserId = id; }
export function setUserPermissionCheck(check) { canManageUsers = check; }
export function setPermissionPermissionCheck(check) { canManagePermissions = check; }

export async function loadUsers() {
  const { data, error } = await supabase.functions.invoke('admin-users', { body: { action: 'list' } });
  if (error) throw error;
  users = Array.isArray(data?.users) ? data.users : [];
  renderUsers();
  return users;
}

function renderUsers() {
  const rows = users.map((user) => {
    const role = String(user.role || '').toLowerCase();
    const lastLogin = user.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleString('ar') : '—';
    const active = user.is_active !== false;
    const isSelf = user.id === currentUserId || user.user_id === currentUserId;
    const actions = canManageUsers() ? `<div class="row-actions"><button class="small-button" data-email-user="${escapeHtml(user.id || user.user_id)}" ${isSelf ? 'disabled title="لا يمكن تعديل بريد حسابك من هنا"' : ''}>البريد</button><button class="small-button" data-toggle-user="${escapeHtml(user.id || user.user_id)}" ${isSelf ? 'disabled title="لا يمكن تعطيل حسابك من هنا"' : ''}>${active ? 'تعطيل' : 'تفعيل'}</button><button class="small-button" data-role-user="${escapeHtml(user.id || user.user_id)}" ${isSelf ? 'disabled title="لا يمكن تغيير دور حسابك"' : ''}>الدور</button>${canManagePermissions() ? `<button class="small-button" data-permissions-user="${escapeHtml(user.id || user.user_id)}" ${isSelf ? 'disabled title="لا يمكن تغيير صلاحيات حسابك"' : ''}>الصلاحيات</button>` : ''}<button class="small-button danger" data-delete-user="${escapeHtml(user.id || user.user_id)}" ${isSelf ? 'disabled title="لا يمكن حذف حسابك من هنا"' : ''}>حذف</button></div>` : '—';
    return `<tr><td>${escapeHtml(user.email || user.user_id || user.id || '—')}${isSelf ? ' <span class="badge">حسابك</span>' : ''}</td><td>${escapeHtml(ROLE_LABELS[role] || role || '—')}</td><td>${active ? '<span class="badge">مفعّل</span>' : '<span class="badge off">معطّل</span>'}</td><td>${escapeHtml(lastLogin)}</td><td>${actions}</td></tr>`;
  });
  document.querySelector('#users-table').innerHTML = renderTable(['البريد / المعرّف', 'الدور', 'الحالة', 'آخر دخول', 'الإجراءات'], rows, 'لم تُرجع الوظيفة الإدارية مستخدمين.');
}

export function bindUserEvents() {
  document.querySelector('#add-user').addEventListener('click', inviteUser);
  document.querySelector('#users-table').addEventListener('click', async (event) => {
    const toggle = event.target.closest('[data-toggle-user]');
    const role = event.target.closest('[data-role-user]');
    const permissions = event.target.closest('[data-permissions-user]');
    const remove = event.target.closest('[data-delete-user]');
    const emailButton = event.target.closest('[data-email-user]');
    if (toggle) {
      const user = users.find((item) => String(item.id || item.user_id) === toggle.dataset.toggleUser);
      if (!user || !window.confirm(`${user.is_active === false ? 'تفعيل' : 'تعطيل'} الحساب ${user.email || ''}؟`)) return;
      try {
        const { error } = await supabase.functions.invoke('admin-users', { body: { action: 'set-active', user_id: user.id || user.user_id, is_active: user.is_active === false } });
        if (error) throw error;
        notify('تم تحديث حالة الحساب.');
        await loadUsers();
      } catch (error) { showError(error, 'تعذر تحديث الحساب.'); }
    }
    if (role) {
      const user = users.find((item) => String(item.id || item.user_id) === role.dataset.roleUser);
      if (user) editRole(user);
    }
    if (permissions) {
      const user = users.find((item) => String(item.id || item.user_id) === permissions.dataset.permissionsUser);
      if (user) editPermissions(user);
    }
    if (remove) {
      const user = users.find((item) => String(item.id || item.user_id) === remove.dataset.deleteUser);
      if (user) await deleteUser(user);
    }
    if (emailButton) {
      const user = users.find((item) => String(item.id || item.user_id) === emailButton.dataset.emailUser);
      if (user) editEmail(user);
    }
  });
}

function editEmail(user) {
  const dialog = document.querySelector('#editor-dialog');
  document.querySelector('#dialog-content').innerHTML = `<div class="dialog-body"><h2>تعديل البريد الإلكتروني</h2><form class="editor-form" id="user-email-form"><label>البريد الجديد<input type="email" name="email" required maxlength="254" value="${escapeHtml(user.email || '')}" autocomplete="email"></label><p class="muted">قد يرسل Supabase رسالة تأكيد إلى البريد الجديد.</p><button class="button button-primary" type="submit">حفظ البريد</button></form></div>`;
  dialog.showModal();
  dialog.querySelector('#user-email-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') || '').trim().toLowerCase();
    try {
      const { error } = await supabase.functions.invoke('admin-users', { body: { action: 'set-email', user_id: user.id || user.user_id, email } });
      if (error) throw error;
      dialog.close();
      notify('تم إرسال طلب تحديث البريد الإلكتروني.');
      await loadUsers();
    } catch (error) { showError(error, 'تعذر تحديث البريد. تحقق من إعدادات بريد Supabase.'); }
  });
}

async function deleteUser(user) {
  if (!window.confirm(`حذف حساب ${user.email || 'المستخدم'} نهائياً؟ لا يمكن التراجع عن ذلك.`)) return;
  try {
    const { error } = await supabase.functions.invoke('admin-users', { body: { action: 'delete', user_id: user.id || user.user_id } });
    if (error) throw error;
    notify('تم حذف الحساب.');
    await loadUsers();
  } catch (error) { showError(error, 'تعذر حذف الحساب. لا يمكن حذف آخر Super Admin فعّال.'); }
}

const PERMISSION_LABELS = {
  'products.read': 'عرض المنتجات', 'products.manage': 'إضافة وتعديل المنتجات', 'products.delete': 'حذف المنتجات',
  'categories.read': 'عرض التصنيفات', 'categories.manage': 'إضافة وتعديل التصنيفات', 'categories.delete': 'حذف التصنيفات',
  'orders.read': 'عرض الطلبات', 'orders.manage': 'تحديث الطلبات',
  'media.read': 'عرض الوسائط', 'media.manage': 'رفع وحذف الوسائط',
  'settings.read': 'عرض الإعدادات', 'settings.manage': 'تعديل الإعدادات',
  'users.read': 'عرض المستخدمين', 'users.manage': 'إدارة المستخدمين', 'activity.read': 'عرض سجل النشاط'
};

function editPermissions(user) {
  const overrides = user.permissions && typeof user.permissions === 'object' ? user.permissions : {};
  const controls = Object.entries(PERMISSION_LABELS).map(([key, label]) => {
    const value = typeof overrides[key] === 'boolean' ? String(overrides[key]) : 'default';
    return `<label>${escapeHtml(label)}<select name="${escapeHtml(key)}"><option value="default" ${value === 'default' ? 'selected' : ''}>حسب الدور (${escapeHtml(ROLE_LABELS[user.role] || user.role)})</option><option value="true" ${value === 'true' ? 'selected' : ''}>منح</option><option value="false" ${value === 'false' ? 'selected' : ''}>منع</option></select></label>`;
  }).join('');
  const dialog = document.querySelector('#editor-dialog');
  document.querySelector('#dialog-content').innerHTML = `<div class="dialog-body"><h2>صلاحيات مخصصة</h2><p class="muted">${escapeHtml(user.email || user.user_id)} — التغييرات تتجاوز صلاحيات الدور الأساسي.</p><form class="editor-form" id="user-permissions-form"><div class="form-grid">${controls}</div><button class="button button-primary" type="submit">حفظ الصلاحيات</button></form></div>`;
  dialog.showModal();
  dialog.querySelector('#user-permissions-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const permissions = Object.fromEntries([...fields.entries()].filter(([, value]) => value !== 'default').map(([key, value]) => [key, value === 'true']));
    try {
      const { error } = await supabase.functions.invoke('admin-users', { body: { action: 'set-permissions', user_id: user.id || user.user_id, permissions } });
      if (error) throw error;
      dialog.close();
      notify('تم تحديث الصلاحيات المخصصة.');
      await loadUsers();
    } catch (error) { showError(error, 'تعذر حفظ الصلاحيات. يتطلب ذلك صلاحية Super Admin.'); }
  });
}

function editRole(user) {
  const choices = Object.entries(ROLE_LABELS).filter(([role]) => role !== 'super_admin' || user.role === role);
  const selected = choices.map(([role, label]) => `<option value="${role}" ${role === user.role ? 'selected' : ''}>${label}</option>`).join('');
  const dialog = document.querySelector('#editor-dialog');
  document.querySelector('#dialog-content').innerHTML = `<div class="dialog-body"><h2>تعديل دور المستخدم</h2><form class="editor-form" id="user-role-form"><p class="muted">${escapeHtml(user.email || user.user_id)}</p><label>الدور<select name="role">${selected}</select></label><button class="button button-primary" type="submit">حفظ الدور</button></form></div>`;
  dialog.showModal();
  dialog.querySelector('#user-role-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const role = new FormData(event.currentTarget).get('role');
    try {
      const { error } = await supabase.functions.invoke('admin-users', { body: { action: 'set-role', user_id: user.id || user.user_id, role } });
      if (error) throw error;
      dialog.close();
      notify('تم تحديث دور المستخدم.');
      await loadUsers();
    } catch (error) { showError(error, 'تعذر تغيير الدور.'); }
  });
}

function inviteUser() {
  const dialog = document.querySelector('#editor-dialog');
  document.querySelector('#dialog-content').innerHTML = `<div class="dialog-body"><h2>دعوة مستخدم إداري</h2><form class="editor-form" id="invite-user-form"><label>البريد الإلكتروني<input type="email" name="email" required maxlength="254" autocomplete="email"></label><label>الدور<select name="role">${Object.entries(ROLE_LABELS).filter(([role]) => role !== 'super_admin').map(([role, label]) => `<option value="${role}">${label}</option>`).join('')}</select></label><p class="muted">سيرسل Supabase رسالة دعوة؛ لا تُدخل كلمة مرور.</p><button class="button button-primary" type="submit">إرسال الدعوة</button></form></div>`;
  dialog.showModal();
  dialog.querySelector('#invite-user-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    try {
      const { error } = await supabase.functions.invoke('admin-users', { body: { action: 'invite', email: String(fields.get('email')).trim(), role: fields.get('role') } });
      if (error) throw error;
      dialog.close();
      notify('تم إرسال الدعوة.');
      await loadUsers();
    } catch (error) { showError(error, 'تعذر إرسال الدعوة. تحقق من نشر الوظيفة وإعداد البريد.'); }
  });
}

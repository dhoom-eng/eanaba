import { supabase } from '../../supabase.js';

export const ROLE_LABELS = {
  super_admin: 'مدير عام',
  admin: 'مدير',
  manager: 'مشرف',
  editor: 'محرر',
  orders_manager: 'مسؤول الطلبات'
};

const ROLE_PERMISSIONS = {
  super_admin: ['*'],
  admin: ['products.read', 'products.manage', 'products.delete', 'categories.read', 'categories.manage', 'categories.delete', 'orders.read', 'orders.manage', 'media.read', 'media.manage', 'settings.read', 'settings.manage', 'users.read', 'users.manage', 'activity.read'],
  manager: ['products.read', 'products.manage', 'products.delete', 'categories.read', 'categories.manage', 'orders.read', 'orders.manage', 'media.read', 'media.manage', 'activity.read'],
  editor: ['products.read', 'products.manage', 'categories.read', 'media.read', 'media.manage'],
  orders_manager: ['orders.read', 'orders.manage']
};

function normalizeRole(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function can(admin, permission) {
  const role = normalizeRole(admin?.role);
  if (role === 'super_admin') return true;
  const overrides = admin?.permissions && typeof admin.permissions === 'object' ? admin.permissions : {};
  if (typeof overrides[permission] === 'boolean') return overrides[permission];
  const granted = ROLE_PERMISSIONS[role] || [];
  return granted.includes('*') || granted.includes(permission);
}

export async function requireAdmin() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) {
    window.location.replace('index.html');
    return null;
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    await supabase.auth.signOut();
    window.location.replace('index.html');
    return null;
  }

  const { data: admin, error } = await supabase
    .from('admin_users')
    .select('*')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  const role = normalizeRole(admin?.role);
  const active = admin?.is_active ?? admin?.active ?? true;
  if (error || !admin || !ROLE_PERMISSIONS[role] || active !== true) {
    await supabase.auth.signOut();
    window.location.replace('index.html?access=denied');
    return null;
  }

  return { user: userData.user, admin: { ...admin, role }, permissions: ROLE_PERMISSIONS[role] };
}

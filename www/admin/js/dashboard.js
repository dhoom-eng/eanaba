import { supabase } from '../../supabase.js';
import { can, requireAdmin, ROLE_LABELS } from './auth.js';
import { notify, showError } from './ui.js';
import { loadProductData, bindProductEvents, setProductUserId, setProductPermissionCheck } from './products.js';
import { loadCategories, bindCategoryEvents, setCategoryUserId, setCategoryPermissionCheck } from './categories.js';
import { loadOrders, bindOrderEvents, setOrderPermissionCheck } from './orders.js';
import { loadSettings, bindSettingsEvents } from './settings.js';
import { loadMedia, bindMediaEvents, setMediaUserId, setMediaPermissionCheck } from './media.js';
import { loadUsers, bindUserEvents, setCurrentUserId, setUserPermissionCheck, setPermissionPermissionCheck } from './users.js';
import { loadActivity } from './activity.js';
import { loadDashboard } from './dashboard-data.js';

const TITLES = {
  dashboard: 'نظرة عامة', products: 'المنتجات', categories: 'التصنيفات', orders: 'الطلبات',
  media: 'مكتبة الوسائط', settings: 'إعدادات المتجر', users: 'المستخدمون والصلاحيات', activity: 'سجل النشاط'
};
let context;
let activeView = 'dashboard';
let realtimeChannel;

function showView(name) {
  if (!TITLES[name]) return;
  const section = document.querySelector(`#view-${name}`);
  const needed = section?.dataset.permission;
  if (needed && !can(context.admin, needed)) {
    notify('لا تملك صلاحية عرض هذا القسم.', 'error');
    return;
  }
  activeView = name;
  document.querySelectorAll('.view').forEach((view) => view.classList.toggle('active', view.id === `view-${name}`));
  document.querySelectorAll('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.view === name));
  document.querySelector('#current-title').textContent = TITLES[name];
  closeMobileSidebar();
  loadCurrentView(name);
}

async function loadCurrentView(name) {
  try {
    if (name === 'dashboard') await loadDashboard((permission) => can(context.admin, permission));
    if (name === 'products') await loadProductData();
    if (name === 'categories') await loadCategories();
    if (name === 'orders') await loadOrders();
    if (name === 'settings') await loadSettings();
    if (name === 'media') await loadMedia();
    if (name === 'users') await loadUsers();
    if (name === 'activity') await loadActivity();
    document.querySelector('#connection-status').className = 'connection-status is-online';
    document.querySelector('#connection-status').lastChild.textContent = ' متصل';
  } catch (error) {
    document.querySelector('#connection-status').className = 'connection-status is-error';
    document.querySelector('#connection-status').lastChild.textContent = ' تعذر تحميل بعض البيانات';
    showError(error, `تعذر تحميل بيانات ${TITLES[name]}. تحقق من اتصال Supabase والجداول وسياسات RLS.`);
    if (name === 'products') document.querySelector('#products-table').innerHTML = '<div class="empty-state">تعذر تحميل المنتجات من Supabase.</div>';
    if (name === 'categories') document.querySelector('#categories-table').innerHTML = '<div class="empty-state">تعذر تحميل التصنيفات من Supabase.</div>';
    if (name === 'orders') document.querySelector('#orders-table').innerHTML = '<div class="empty-state">تعذر تحميل الطلبات. لن تُعرض بيانات وهمية.</div>';
    if (name === 'media') document.querySelector('#media-grid').innerHTML = '<div class="empty-state">تعذر قراءة bucket الوسائط أو لا تسمح سياساته بالوصول.</div>';
    if (name === 'users') document.querySelector('#users-table').innerHTML = '<div class="empty-state">تعذر تحميل المستخدمين. تحقق من نشر Edge Function.</div>';
    if (name === 'activity') document.querySelector('#activity-table').innerHTML = '<div class="empty-state">تعذر قراءة سجل النشاط.</div>';
  }
}

function applyPermissions() {
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    const view = button.dataset.view;
    button.hidden = view !== 'dashboard' && !can(context.admin, `${view}.read`);
  });
  document.querySelector('#add-product').hidden = !can(context.admin, 'products.manage');
  document.querySelector('#add-category').hidden = !can(context.admin, 'categories.manage');
  document.querySelector('#add-user').hidden = !can(context.admin, 'users.manage');
  document.querySelector('#media-upload').disabled = !can(context.admin, 'media.manage');
  document.querySelector('.upload-label').hidden = !can(context.admin, 'media.manage');
  if (!can(context.admin, 'settings.manage')) {
    document.querySelectorAll('#settings-form input, #settings-form textarea, #settings-form button').forEach((element) => { element.disabled = true; });
  }
  document.querySelectorAll('.view[data-permission]').forEach((view) => {
    if (!can(context.admin, view.dataset.permission)) view.setAttribute('aria-hidden', 'true');
  });
}

function closeMobileSidebar() {
  document.querySelector('#sidebar').classList.remove('open');
  document.querySelector('#sidebar-overlay').classList.remove('open');
}

function bindNavigation() {
  document.querySelector('.side-nav').addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (button && !button.hidden) showView(button.dataset.view);
  });
  document.querySelectorAll('[data-goto]').forEach((button) => button.addEventListener('click', () => showView(button.dataset.goto)));
  document.querySelectorAll('[data-refresh]').forEach((button) => button.addEventListener('click', () => loadCurrentView(activeView)));
  document.querySelector('#mobile-menu').addEventListener('click', () => {
    document.querySelector('#sidebar').classList.add('open');
    document.querySelector('#sidebar-overlay').classList.add('open');
  });
  document.querySelector('#sidebar-overlay').addEventListener('click', closeMobileSidebar);
  document.querySelector('#collapse-sidebar').addEventListener('click', () => {
    document.body.classList.toggle('sidebar-collapsed');
    localStorage.setItem('eanaba-admin-sidebar', document.body.classList.contains('sidebar-collapsed') ? 'collapsed' : 'expanded');
  });
  if (localStorage.getItem('eanaba-admin-sidebar') === 'collapsed') document.body.classList.add('sidebar-collapsed');
}

function bindTheme() {
  const theme = localStorage.getItem('eanaba-admin-theme');
  if (theme === 'dark') {
    document.body.classList.add('dark-theme');
    document.querySelector('#theme-button').innerHTML = '<i data-lucide="sun" aria-hidden="true"></i>';
  }
  document.querySelector('#theme-button').addEventListener('click', () => {
    document.body.classList.toggle('dark-theme');
    const isDark = document.body.classList.contains('dark-theme');
    localStorage.setItem('eanaba-admin-theme', isDark ? 'dark' : 'light');
    document.querySelector('#theme-button').innerHTML = `<i data-lucide="${isDark ? 'sun' : 'moon'}" aria-hidden="true"></i>`;
    window.lucide?.createIcons?.();
  });
}

function bindSession() {
  document.querySelector('#signout-button').addEventListener('click', async () => {
    await supabase.auth.signOut();
    window.location.replace('index.html');
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session) window.location.replace('index.html');
  });
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const { data } = await supabase.auth.getUser();
    if (!data.user || data.user.id !== context.user.id) window.location.replace('index.html');
  });
}

function subscribeToChanges() {
  realtimeChannel = supabase.channel('admin-dashboard-refresh')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => loadCurrentView(activeView))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () => loadCurrentView(activeView))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => loadCurrentView(activeView))
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        document.querySelector('#connection-status').title = 'التحديث الفوري غير متاح؛ استخدم زر تحديث البيانات.';
      }
    });
  window.addEventListener('beforeunload', () => { if (realtimeChannel) supabase.removeChannel(realtimeChannel); }, { once: true });
}

async function initialize() {
  context = await requireAdmin();
  if (!context) return;
  window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
  document.documentElement.classList.remove('auth-pending');
  const label = ROLE_LABELS[context.admin.role] || context.admin.role;
  document.querySelector('#profile-role').textContent = label;
  document.querySelector('#profile-name').textContent = context.user.user_metadata?.full_name || context.user.email || 'مستخدم الإدارة';
  document.querySelector('#profile-avatar').textContent = (context.user.email || 'ع').slice(0, 1).toLocaleUpperCase();
  setProductUserId(context.user.id);
  setCategoryUserId(context.user.id);
  setMediaUserId(context.user.id);
  setCurrentUserId(context.user.id);
  setProductPermissionCheck((permission) => can(context.admin, permission));
  setCategoryPermissionCheck((permission) => can(context.admin, permission));
  setOrderPermissionCheck(() => can(context.admin, 'orders.manage'));
  setMediaPermissionCheck(() => can(context.admin, 'media.manage'));
  setUserPermissionCheck(() => can(context.admin, 'users.manage'));
  setPermissionPermissionCheck(() => context.admin.role === 'super_admin');
  applyPermissions();
  bindNavigation();
  bindTheme();
  bindSession();
  if (can(context.admin, 'products.read')) bindProductEvents();
  if (can(context.admin, 'categories.read')) bindCategoryEvents();
  if (can(context.admin, 'orders.read')) bindOrderEvents();
  if (can(context.admin, 'settings.read')) bindSettingsEvents();
  if (can(context.admin, 'media.read')) bindMediaEvents();
  if (can(context.admin, 'users.read')) bindUserEvents();
  subscribeToChanges();
  await loadCurrentView('dashboard');
}

initialize().catch((error) => {
  console.error(error);
  window.location.replace('index.html?access=error');
});

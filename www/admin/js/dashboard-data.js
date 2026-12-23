import { supabase } from '../../supabase.js';
import { escapeHtml, setText, formatMoney } from './ui.js';

const setMetric = (selector, value) => setText(selector, value == null ? '—' : Number(value).toLocaleString('ar'));
const pick = (row, keys) => keys.map((key) => row?.[key]).find((value) => value !== undefined && value !== null);
const STATUS_LABELS = { new: 'جديد', reviewing: 'قيد المراجعة', preparing: 'قيد التجهيز', ready: 'جاهز', out_for_delivery: 'خرج للتوصيل', completed: 'مكتمل', cancelled: 'ملغي' };

export async function loadDashboard(canRead = () => true) {
  const notice = document.querySelector('#schema-notice');
  const issues = [];
  const [productsResult, categoriesResult, ordersResult] = await Promise.all([
    canRead('products.read') ? supabase.from('products').select('id, name, price, is_available, slug, image_url') : Promise.resolve({ data: null, error: null }),
    canRead('categories.read') ? supabase.from('categories').select('id') : Promise.resolve({ data: null, error: null }),
    canRead('orders.read') ? supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(500) : Promise.resolve({ data: null, error: null })
  ]);

  if (!canRead('products.read')) {
    setText('#stat-products', '—'); setText('#stat-available', '—'); setText('#stat-unavailable', '—');
  } else if (productsResult.error) issues.push('تعذر قراءة المنتجات: ' + productsResult.error.message);
  else {
    const products = productsResult.data || [];
    setMetric('#stat-products', products.length);
    setMetric('#stat-available', products.filter((item) => item.is_available === true).length);
    setMetric('#stat-unavailable', products.filter((item) => item.is_available !== true).length);
  }
  if (!canRead('categories.read')) setText('#stat-categories', '—');
  else if (categoriesResult.error) issues.push('تعذر قراءة التصنيفات: ' + categoriesResult.error.message);
  else setMetric('#stat-categories', categoriesResult.data?.length ?? 0);

  if (!canRead('orders.read')) {
    setText('#recent-orders', 'لا تملك صلاحية الاطلاع على الطلبات.');
    setText('#stat-orders', '—'); setText('#stat-new-orders', '—'); setText('#sales-total', '—');
    setText('#sales-note', 'المبيعات متاحة لمستخدمي إدارة الطلبات فقط.');
  } else if (ordersResult.error) {
    issues.push('تعذر قراءة الطلبات؛ قد لا يكون جدول الطلبات مُعدّاً بعد.');
    setText('#recent-orders', 'لا تتوفر بيانات طلبات قابلة للقراءة.');
    setText('#stat-orders', '—');
    setText('#stat-new-orders', '—');
    setText('#sales-total', '—');
    setText('#sales-note', 'لم يُحتسب رقم المبيعات لعدم توفر بيانات الطلبات.');
  } else {
    const orders = ordersResult.data || [];
    setMetric('#stat-orders', orders.length);
    setMetric('#stat-new-orders', orders.filter((order) => ['new', 'جديد'].includes(order.status)).length);
    const totalValues = orders.filter((order) => order.status === 'completed' || order.status === 'مكتمل').map((order) => Number(pick(order, ['total', 'total_amount', 'grand_total']))).filter(Number.isFinite);
    if (totalValues.length) {
      setText('#sales-total', formatMoney(totalValues.reduce((sum, value) => sum + value, 0)));
      setText('#sales-note', 'إجمالي الطلبات المكتملة ذات المبالغ المتاحة.');
    } else {
      setText('#sales-total', '—');
      setText('#sales-note', 'لا توجد مبالغ موثوقة لطلبات مكتملة في البيانات المتاحة.');
    }
    renderRecentOrders(orders.slice(0, 6));
    renderPopularProducts(orders);
  }

  notice.hidden = issues.length === 0;
  notice.textContent = issues.join(' ');
}

function renderRecentOrders(orders) {
  const container = document.querySelector('#recent-orders');
  if (!orders.length) { container.innerHTML = '<div class="empty-state">لا توجد طلبات محفوظة حالياً.</div>'; return; }
  const rows = orders.map((order) => `<tr><td>${escapeHtml(pick(order, ['order_number', 'order_no', 'id']) || '—')}</td><td>${escapeHtml(pick(order, ['customer_name', 'name']) || '—')}</td><td>${escapeHtml(STATUS_LABELS[order.status] || order.status || '—')}</td><td>${pick(order, ['total', 'total_amount', 'grand_total']) == null ? '—' : formatMoney(pick(order, ['total', 'total_amount', 'grand_total']))}</td><td>${escapeHtml(order.created_at ? new Date(order.created_at).toLocaleDateString('ar') : '—')}</td></tr>`).join('');
  container.innerHTML = `<table class="data-table"><thead><tr><th>رقم الطلب</th><th>العميل</th><th>الحالة</th><th>الإجمالي</th><th>التاريخ</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderPopularProducts(orders) {
  const counts = new Map();
  for (const order of orders) {
    const items = Array.isArray(order.items) ? order.items : Array.isArray(order.order_items) ? order.order_items : [];
    for (const item of items) {
      const name = item.name || item.product_name || item.slug;
      if (!name) continue;
      const quantity = Number(item.quantity || 0);
      if (Number.isFinite(quantity) && quantity > 0) counts.set(name, (counts.get(name) || 0) + quantity);
    }
  }
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const container = document.querySelector('#popular-products');
  if (!entries.length) { container.textContent = 'لا تتوفر بيانات أصناف داخل الطلبات لاحتساب الأكثر طلباً.'; return; }
  const max = entries[0][1];
  container.innerHTML = entries.map(([name, count]) => `<div class="popular-stat"><div><strong>${escapeHtml(name)}</strong><span>${count.toLocaleString('ar')} طلب</span></div><div class="popular-track"><i style="width:${Math.max(4, Math.round(count / max * 100))}%"></i></div></div>`).join('');
}

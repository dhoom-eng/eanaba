import { supabase } from '../../supabase.js';
import { escapeHtml, notify, showError, openDialog, formatMoney, renderTable } from './ui.js';

const STATUSES = [
  ['new', 'جديد'], ['reviewing', 'قيد المراجعة'], ['preparing', 'قيد التجهيز'],
  ['ready', 'جاهز'], ['out_for_delivery', 'خرج للتوصيل'], ['completed', 'مكتمل'], ['cancelled', 'ملغي']
];
let orders = [];
let canManageOrders = () => false;

export function setOrderPermissionCheck(check) { canManageOrders = check; }

export async function loadOrders() {
  const { data, error } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) throw error;
  orders = data || [];
  renderOrders();
  return orders;
}

const statusName = (value) => STATUSES.find(([code]) => code === value)?.[1] || value || '—';
const getField = (row, keys) => keys.map((key) => row?.[key]).find((value) => value !== undefined && value !== null && value !== '');

function renderOrders() {
  const query = document.querySelector('#order-search').value.trim().toLocaleLowerCase();
  const status = document.querySelector('#order-status-filter').value;
  const filtered = orders.filter((order) => {
    const haystack = [getField(order, ['order_number', 'order_no', 'id']), getField(order, ['customer_name', 'name']), order.phone].join(' ').toLocaleLowerCase();
    return (!query || haystack.includes(query)) && (!status || order.status === status);
  });
  const rows = filtered.map((order) => {
    const id = getField(order, ['id', 'order_number', 'order_no']);
    const number = getField(order, ['order_number', 'order_no', 'id']);
    const customer = getField(order, ['customer_name', 'name']) || '—';
    const total = getField(order, ['total', 'total_amount', 'grand_total']);
    const date = order.created_at ? new Date(order.created_at).toLocaleString('ar') : '—';
    return `<tr><td>${escapeHtml(String(number).slice(0, 12))}</td><td>${escapeHtml(customer)}</td><td dir="ltr">${escapeHtml(order.phone || '—')}</td><td>${total == null ? '—' : formatMoney(total)}</td><td><span class="badge ${['cancelled', 'completed'].includes(order.status) ? 'off' : ''}">${escapeHtml(statusName(order.status))}</span></td><td>${escapeHtml(date)}</td><td><div class="row-actions"><button class="small-button" data-order-detail="${escapeHtml(id)}">التفاصيل</button></div></td></tr>`;
  });
  document.querySelector('#orders-table').innerHTML = renderTable(['رقم الطلب', 'العميل', 'الهاتف', 'الإجمالي', 'الحالة', 'التاريخ', 'الإجراءات'], rows, 'لا توجد طلبات محفوظة. الطلبات المرسلة إلى واتساب وحده لا تظهر هنا.');
}

export function bindOrderEvents() {
  document.querySelector('#order-search').addEventListener('input', renderOrders);
  document.querySelector('#order-status-filter').addEventListener('change', renderOrders);
  document.querySelector('#orders-table').addEventListener('click', (event) => {
    const button = event.target.closest('[data-order-detail]');
    if (button) openOrderDetails(orders.find((order) => String(order.id ?? order.order_number ?? order.order_no) === button.dataset.orderDetail));
  });
}

function openOrderDetails(order) {
  if (!order) return;
  const items = Array.isArray(order.items) ? order.items : Array.isArray(order.order_items) ? order.order_items : [];
  const itemRows = items.map((item) => `<tr><td>${escapeHtml(item.name || item.product_name || item.slug || 'منتج')}</td><td>${escapeHtml(item.quantity ?? '—')}</td><td>${item.price == null ? '—' : formatMoney(item.price)}</td><td>${item.total == null ? '—' : formatMoney(item.total)}</td></tr>`).join('');
  const location = order.latitude && order.longitude ? `https://www.google.com/maps?q=${encodeURIComponent(order.latitude)},${encodeURIComponent(order.longitude)}` : order.location_url || order.maps_url || '';
  const locationLink = /^https:\/\//.test(location) ? `<a href="${escapeHtml(location)}" target="_blank" rel="noopener">فتح الموقع ↗</a>` : 'غير متوفر';
  const fulfillment = order.fulfillment === 'delivery' ? 'توصيل' : order.fulfillment === 'pickup' ? 'استلام ذاتي' : order.fulfillment || '—';
  const statusControl = canManageOrders() ? `<label class="editor-form" style="margin-top:16px">حالة الطلب<select id="order-status-edit">${STATUSES.map(([code, label]) => `<option value="${code}" ${order.status === code ? 'selected' : ''}>${label}</option>`).join('')}</select><button class="button button-primary" id="save-order-status">حفظ الحالة</button></label>` : '';
  const dialog = openDialog(`تفاصيل الطلب ${getField(order, ['order_number', 'order_no', 'id'])}`, `<div class="order-detail"><p><strong>العميل:</strong> ${escapeHtml(getField(order, ['customer_name', 'name']) || '—')}</p><p><strong>الهاتف:</strong> <span dir="ltr">${escapeHtml(order.phone || '—')}</span></p><p><strong>الاستلام:</strong> ${escapeHtml(fulfillment)}</p><p><strong>العنوان:</strong> ${escapeHtml(order.address || order.delivery_address || '—')}</p><p><strong>الموقع:</strong> ${locationLink}</p><p><strong>الإجمالي:</strong> ${order.total == null ? '—' : formatMoney(order.total)}</p><div class="table-wrap"><table class="data-table"><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${itemRows || '<tr><td colspan="4">لا توجد تفاصيل أصناف متاحة.</td></tr>'}</tbody></table></div>${statusControl}${order.phone ? `<a class="button button-secondary" style="margin-top:12px" href="https://wa.me/${String(order.phone).replace(/\D/g, '')}" target="_blank" rel="noopener">محادثة واتساب ↗</a>` : ''}</div>`);
  dialog.querySelector('#save-order-status')?.addEventListener('click', async () => {
    const nextStatus = dialog.querySelector('#order-status-edit').value;
    const { error } = await supabase.from('orders').update({ status: nextStatus }).eq('id', order.id);
    if (error) return showError(error, 'تعذر تحديث حالة الطلب.');
    dialog.close();
    notify('تم تحديث حالة الطلب.');
    try { await loadOrders(); } catch (loadError) { showError(loadError); }
  });
}

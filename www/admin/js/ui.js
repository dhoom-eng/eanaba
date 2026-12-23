export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

export function safeImageUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(String(value), window.location.href);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

export function notify(message, type = 'success') {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.dataset.type = type;
  toast.classList.add('show');
  window.clearTimeout(notify.timer);
  notify.timer = window.setTimeout(() => toast.classList.remove('show'), 3200);
}

export function showError(error, fallback = 'تعذر إكمال العملية.') {
  console.error(error);
  let message = error?.message || fallback;
  if (/row-level security|permission denied|not allowed/i.test(message)) {
    message = 'رفضت قاعدة البيانات العملية. تحقق من صلاحيات المستخدم وسياسات RLS.';
  } else if (/does not exist|schema cache|could not find the table/i.test(message)) {
    message = 'الجدول أو العمود المطلوب غير متاح في مخطط Supabase الحالي.';
  }
  notify(message, 'error');
}

export function setText(selector, value) {
  const element = document.querySelector(selector);
  if (element) element.textContent = value == null ? '—' : String(value);
}

export function renderTable(headers, rows, emptyMessage = 'لا توجد بيانات لعرضها.') {
  if (!rows.length) return `<div class="empty-state">${escapeHtml(emptyMessage)}</div>`;
  return `<table class="data-table"><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

export function openDialog(title, bodyHtml) {
  const dialog = document.querySelector('#editor-dialog');
  document.querySelector('#dialog-content').innerHTML = `<div class="dialog-body"><h2>${escapeHtml(title)}</h2>${bodyHtml}</div>`;
  dialog.showModal();
  return dialog;
}

export const formatMoney = (value) => `${Number(value || 0).toLocaleString('ar')} ر.ي`;

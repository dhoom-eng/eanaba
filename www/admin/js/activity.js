import { supabase } from '../../supabase.js';
import { escapeHtml, renderTable } from './ui.js';

export async function loadActivity() {
  const { data, error } = await supabase.from('admin_activity').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  const rows = (data || []).map((item) => `<tr><td>${escapeHtml(item.actor_email || item.user_id || '—')}</td><td>${escapeHtml(item.action || '—')}</td><td>${escapeHtml(item.entity_type || '—')}</td><td>${escapeHtml(item.entity_id || '—')}</td><td>${escapeHtml(item.created_at ? new Date(item.created_at).toLocaleString('ar') : '—')}</td></tr>`);
  document.querySelector('#activity-table').innerHTML = renderTable(['المستخدم', 'العملية', 'العنصر', 'المعرّف', 'الوقت'], rows, 'لا توجد أحداث مسجلة في سجل النشاط.');
  return data || [];
}

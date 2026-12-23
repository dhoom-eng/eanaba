import { supabase } from '../../supabase.js';
import { escapeHtml, safeImageUrl, notify, showError } from './ui.js';

const BUCKET = 'store-media';
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
let userId = '';
let files = [];
let canManageMedia = () => false;

export function setMediaUserId(id) { userId = id; }
export function setMediaPermissionCheck(check) { canManageMedia = check; }

export async function loadMedia() {
  const { data, error } = await supabase.storage.from(BUCKET).list('', { limit: 100, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;
  const objects = [];
  for (const entry of data || []) {
    if (entry.id) objects.push({ ...entry, path: entry.name });
    else {
      const { data: nested, error: nestedError } = await supabase.storage.from(BUCKET).list(entry.name, { limit: 100, sortBy: { column: 'name', order: 'asc' } });
      if (nestedError) continue;
      for (const item of nested || []) if (item.id) objects.push({ ...item, path: `${entry.name}/${item.name}` });
    }
  }
  files = objects;
  renderMedia();
  return files;
}

function renderMedia() {
  const query = document.querySelector('#media-search').value.trim().toLocaleLowerCase();
  const visible = files.filter((file) => file.name.toLocaleLowerCase().includes(query));
  const grid = document.querySelector('#media-grid');
  if (!visible.length) {
    grid.innerHTML = '<div class="empty-state">لا توجد صور متاحة في المكتبة.</div>';
    return;
  }
  grid.innerHTML = visible.map((file) => {
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(file.path);
    const url = safeImageUrl(data.publicUrl);
    return `<article class="media-card"><img src="${escapeHtml(url)}" alt="${escapeHtml(file.name)}" loading="lazy"><footer><span title="${escapeHtml(file.path)}">${escapeHtml(file.name)}</span>${canManageMedia() ? `<button class="small-button danger" data-delete-media="${escapeHtml(file.path)}">حذف</button>` : ''}</footer></article>`;
  }).join('');
}

export function bindMediaEvents() {
  document.querySelector('#media-search').addEventListener('input', renderMedia);
  document.querySelector('#media-upload').addEventListener('change', uploadSelected);
  document.querySelector('#media-grid').addEventListener('click', (event) => {
    const button = event.target.closest('[data-delete-media]');
    if (button) deleteMedia(button.dataset.deleteMedia);
  });
}

async function uploadSelected(event) {
  const selected = [...event.target.files];
  event.target.value = '';
  if (!selected.length) return;
  try {
    for (const file of selected) {
      if (!TYPES.has(file.type)) throw new Error(`نوع الملف غير مسموح: ${file.name}`);
      if (file.size > MAX_BYTES) throw new Error(`حجم ${file.name} يتجاوز 5 ميغابايت.`);
    }
    for (const file of selected) {
      const ext = file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'image';
      const path = `${userId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
    }
    notify(`تم رفع ${selected.length.toLocaleString('ar')} صورة.`);
    await loadMedia();
  } catch (error) { showError(error, 'تعذر رفع الصور. تحقق من bucket store-media وسياساته.'); }
}

async function deleteMedia(path) {
  const filename = path.split('/').pop();
  if (!window.confirm(`حذف الصورة «${filename}»؟ سيتم أولاً التحقق من عدم ارتباطها بمنتج أو تصنيف.`)) return;
  const [productsResult, categoriesResult] = await Promise.all([
    supabase.from('products').select('image_url'),
    supabase.from('categories').select('image_url')
  ]);
  if (productsResult.error || categoriesResult.error) return showError(productsResult.error || categoriesResult.error, 'تعذر التحقق من ارتباط الصورة؛ أوقفنا الحذف حمايةً للبيانات.');
  const { data: publicData } = supabase.storage.from(BUCKET).getPublicUrl(path);
  const target = publicData.publicUrl;
  const referenced = [...(productsResult.data || []), ...(categoriesResult.data || [])].some((row) => row.image_url === target);
  if (referenced) return notify('لا يمكن حذف صورة مرتبطة بمنتج أو تصنيف. استبدل الصورة أو أزل ارتباطها أولاً.', 'error');
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) return showError(error, 'تعذر حذف الصورة.');
  notify('تم حذف الصورة.');
  try { await loadMedia(); } catch (loadError) { showError(loadError); }
}

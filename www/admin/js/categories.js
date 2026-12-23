import { supabase } from '../../supabase.js';
import { escapeHtml, safeImageUrl, notify, showError, openDialog, renderTable } from './ui.js';
import { loadProductData } from './products.js';

let categories = [];
let products = [];
let userId = '';
let permissionCheck = () => false;

export function setCategoryPermissionCheck(check) { permissionCheck = check; }

export async function loadCategories() {
  const [categoryResult, productResult] = await Promise.all([
    supabase.from('categories').select('*').order('sort_order', { ascending: true }),
    supabase.from('products').select('*')
  ]);
  if (categoryResult.error) throw categoryResult.error;
  if (productResult.error) throw productResult.error;
  categories = categoryResult.data || [];
  products = productResult.data || [];
  renderCategories();
  return categories;
}

export function setCategoryUserId(value) { userId = value; }

function renderCategories() {
  const rows = categories.map((category) => {
    const image = safeImageUrl(category.image_url);
    const thumb = image ? `<img class="product-thumb" src="${escapeHtml(image)}" alt="" loading="lazy">` : '<span class="product-thumb"></span>';
    const related = products.filter((product) => {
      const fk = Object.keys(product).find((key) => /category_id$/i.test(key));
      return fk && String(product[fk]) === String(category.id);
    }).length;
    const state = category.is_active === false ? '<span class="badge off">مخفي</span>' : '<span class="badge">ظاهر</span>';
    return `<tr><td><div class="product-cell">${thumb}<span><strong>${escapeHtml(category.name)}</strong><small>${escapeHtml(category.slug || '')}</small></span></div></td><td>${escapeHtml(category.sort_order ?? category.display_order ?? '—')}</td><td>${state}</td><td>${related.toLocaleString('ar')}</td><td><div class="row-actions">${permissionCheck('categories.manage') ? `<button class="small-button" data-edit-category="${escapeHtml(category.id)}">تعديل</button>` : ''}${permissionCheck('categories.delete') ? `<button class="small-button danger" data-delete-category="${escapeHtml(category.id)}">حذف</button>` : ''}</div></td></tr>`;
  });
  document.querySelector('#categories-table').innerHTML = renderTable(['التصنيف', 'الترتيب', 'الحالة', 'المنتجات المرتبطة', 'الإجراءات'], rows, 'لا توجد تصنيفات في قاعدة البيانات.');
}

export function bindCategoryEvents() {
  document.querySelector('#add-category').addEventListener('click', () => openCategoryEditor());
  document.querySelector('#categories-table').addEventListener('click', (event) => {
    const edit = event.target.closest('[data-edit-category]');
    const remove = event.target.closest('[data-delete-category]');
    if (edit && permissionCheck('categories.manage')) openCategoryEditor(categories.find((item) => String(item.id) === edit.dataset.editCategory));
    if (remove && permissionCheck('categories.delete')) deleteCategory(categories.find((item) => String(item.id) === remove.dataset.deleteCategory));
  });
}

function slugify(value) {
  return String(value || '').trim().toLocaleLowerCase().replace(/[\u064B-\u065F\u0670]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
}

async function openCategoryEditor(category = null) {
  const dialog = openDialog(category ? 'تعديل التصنيف' : 'إضافة تصنيف', `<form class="editor-form" id="category-form">
    <label>اسم التصنيف<input name="name" required maxlength="100" value="${escapeHtml(category?.name || '')}"></label>
    <label>slug<input name="slug" maxlength="120" value="${escapeHtml(category?.slug || '')}" placeholder="يُنشأ من الاسم"></label>
    <label>صورة التصنيف (رابط)<input name="image_url" type="url" maxlength="1000" value="${escapeHtml(category?.image_url || '')}"></label>
    <label>ترتيب الظهور<input name="sort_order" type="number" step="1" value="${escapeHtml(category?.sort_order ?? category?.display_order ?? 0)}"></label>
    <label class="check-field"><input name="is_active" type="checkbox" ${category?.is_active !== false ? 'checked' : ''}><span>التصنيف ظاهر للعملاء</span></label>
    <button class="button button-primary" type="submit">${category ? 'حفظ التعديلات' : 'إضافة التصنيف'}</button>
  </form>`);
  const form = dialog.querySelector('#category-form');
  form.elements.name.addEventListener('input', () => {
    if (!category || !form.elements.slug.dataset.edited) form.elements.slug.value = slugify(form.elements.name.value);
  });
  form.elements.slug.addEventListener('input', () => { form.elements.slug.dataset.edited = 'true'; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const fields = new FormData(form);
      const name = String(fields.get('name') || '').trim();
      const payload = {
        name,
        slug: String(fields.get('slug') || slugify(name)).trim(),
        image_url: String(fields.get('image_url') || '').trim() || null,
        sort_order: Number(fields.get('sort_order') || 0),
        is_active: fields.get('is_active') === 'on'
      };
      if (!name) throw new Error('اسم التصنيف مطلوب.');
      const result = category
        ? await supabase.from('categories').update(payload).eq('id', category.id)
        : await supabase.from('categories').insert(payload);
      if (result.error) throw result.error;
      dialog.close();
      notify(category ? 'تم تحديث التصنيف.' : 'تمت إضافة التصنيف.');
      await Promise.all([loadCategories(), loadProductData()]);
    } catch (error) {
      showError(error, 'تعذر حفظ التصنيف. تحقق من أسماء أعمدة جدول التصنيفات وسياسات RLS.');
    } finally { button.disabled = false; }
  });
}

async function deleteCategory(category) {
  if (!category) return;
  const foreignKey = products[0] && Object.keys(products[0]).find((key) => /category_id$/i.test(key));
  if (!foreignKey && products.length) {
    return notify('تعذر التحقق من علاقة المنتجات بالتصنيف؛ أوقفنا الحذف حمايةً للبيانات.', 'error');
  }
  const relatedCount = foreignKey ? products.filter((product) => String(product[foreignKey]) === String(category.id)).length : 0;
  if (relatedCount) return notify(`لا يمكن حذف هذا التصنيف لارتباط ${relatedCount.toLocaleString('ar')} منتجاً به. انقل المنتجات إلى تصنيف آخر أولاً.`, 'error');
  if (!window.confirm(`حذف التصنيف «${category.name}»؟`)) return;
  const { error } = await supabase.from('categories').delete().eq('id', category.id);
  if (error) return showError(error, 'تعذر حذف التصنيف.');
  notify('تم حذف التصنيف.');
  try { await Promise.all([loadCategories(), loadProductData()]); } catch (loadError) { showError(loadError); }
}

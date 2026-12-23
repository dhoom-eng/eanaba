import { supabase } from '../../supabase.js';
import { escapeHtml, safeImageUrl, notify, showError, openDialog, formatMoney, renderTable } from './ui.js';

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
let products = [];
let categories = [];
let currentUserId = '';
let permissionCheck = () => false;

export function setProductPermissionCheck(check) { permissionCheck = check; }

export async function loadProductData() {
  const [productResult, categoryResult] = await Promise.all([
    supabase.from('products').select('*, categories(name)').order('id'),
    supabase.from('categories').select('*').order('sort_order', { ascending: true })
  ]);
  if (productResult.error) throw productResult.error;
  if (categoryResult.error) throw categoryResult.error;
  products = productResult.data || [];
  categories = categoryResult.data || [];
  renderProducts();
  updateCategoryFilter();
  return { products, categories };
}

function categoryLabel(product) {
  const relation = Array.isArray(product.categories) ? product.categories[0] : product.categories;
  if (relation?.name) return relation.name;
  const fk = Object.keys(product).find((key) => /category_id$/i.test(key));
  return categories.find((category) => String(category.id) === String(product[fk]))?.name || '—';
}

function renderProducts() {
  const query = document.querySelector('#product-search').value.trim().toLocaleLowerCase();
  const categoryId = document.querySelector('#product-category-filter').value;
  const availability = document.querySelector('#product-availability-filter').value;
  const rows = products.filter((product) => {
    const matchSearch = !query || `${product.name || ''} ${product.slug || ''}`.toLocaleLowerCase().includes(query);
    const fk = Object.keys(product).find((key) => /category_id$/i.test(key)) || 'category_id';
    const matchCategory = !categoryId || String(product[fk]) === categoryId;
    const matchAvailability = availability === '' || String(product.is_available === true) === availability;
    return matchSearch && matchCategory && matchAvailability;
  }).map((product) => {
    const image = safeImageUrl(product.image_url);
    const imageHtml = image ? `<img class="product-thumb" src="${escapeHtml(image)}" alt="" loading="lazy">` : '<span class="product-thumb"></span>';
    const availabilityHtml = product.is_available ? '<span class="badge">متاح</span>' : '<span class="badge off">غير متاح</span>';
    return `<tr><td><div class="product-cell">${imageHtml}<span><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.slug || '')}</small></span></div></td><td>${escapeHtml(categoryLabel(product))}</td><td>${formatMoney(product.price)}</td><td>${availabilityHtml}</td><td>${escapeHtml(product.sort_order ?? product.display_order ?? '—')}</td><td><div class="row-actions">${permissionCheck('products.manage') ? `<button class="small-button" data-edit-product="${escapeHtml(product.id)}">تعديل</button>` : ''}${permissionCheck('products.delete') ? `<button class="small-button danger" data-delete-product="${escapeHtml(product.id)}">حذف</button>` : ''}</div></td></tr>`;
  });
  document.querySelector('#products-table').innerHTML = renderTable(['المنتج', 'التصنيف', 'السعر', 'التوفر', 'الترتيب', 'الإجراءات'], rows, 'لا توجد منتجات مطابقة أو أن الجدول فارغ.');
}

function updateCategoryFilter() {
  const select = document.querySelector('#product-category-filter');
  const selected = select.value;
  select.innerHTML = '<option value="">كل التصنيفات</option>' + categories.map((category) => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}</option>`).join('');
  select.value = selected;
}

function slugify(value) {
  return value.trim().toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

async function uploadProductImage(file) {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) throw new Error('نوع الصورة غير مسموح. استخدم JPG أو PNG أو WebP أو AVIF.');
  if (file.size > MAX_IMAGE_SIZE) throw new Error('حجم الصورة يتجاوز 5 ميغابايت.');
  const safeName = file.name.normalize('NFKD').replace(/[^\w.-]+/g, '-').slice(-80) || 'image';
  const path = `${currentUserId}/${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage.from('store-media').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  const { data } = supabase.storage.from('store-media').getPublicUrl(path);
  return data.publicUrl;
}

export function setProductUserId(userId) {
  currentUserId = userId;
}

export function bindProductEvents() {
  ['#product-search', '#product-category-filter', '#product-availability-filter'].forEach((selector) => {
    const element = document.querySelector(selector);
    element.addEventListener(selector === '#product-search' ? 'input' : 'change', renderProducts);
  });
  document.querySelector('#add-product').addEventListener('click', () => openProductEditor());
  document.querySelector('#products-table').addEventListener('click', (event) => {
    const edit = event.target.closest('[data-edit-product]');
    const remove = event.target.closest('[data-delete-product]');
    if (edit && permissionCheck('products.manage')) openProductEditor(products.find((item) => String(item.id) === edit.dataset.editProduct));
    if (remove && permissionCheck('products.delete')) deleteProduct(products.find((item) => String(item.id) === remove.dataset.deleteProduct));
  });
}

function openProductEditor(product = null) {
  if (!categories.length) {
    notify('أضف تصنيفاً أولاً قبل إنشاء منتج.', 'error');
    return;
  }
  const categoryOptions = categories.map((category) => `<option value="${escapeHtml(category.id)}" ${String(category.id) === String(product?.category_id) ? 'selected' : ''}>${escapeHtml(category.name)}</option>`).join('');
  const dialog = openDialog(product ? 'تعديل المنتج' : 'إضافة منتج', `<form class="editor-form" id="product-form">
    <label>اسم المنتج<input name="name" required maxlength="120" value="${escapeHtml(product?.name || '')}"></label>
    <label>الوصف<textarea name="description" rows="3" maxlength="700">${escapeHtml(product?.description || '')}</textarea></label>
    <label>السعر (ريال يمني)<input name="price" type="number" min="0" step="1" required value="${escapeHtml(product?.price ?? '')}"></label>
    <label>رابط الصورة<input name="image_url" type="url" maxlength="1000" value="${escapeHtml(product?.image_url || '')}" placeholder="أو ارفع صورة أدناه"></label>
    <label>رفع صورة (حد أقصى 5 ميغابايت)<input name="image_file" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label>
    <label>التصنيف<select name="category_id" required>${categoryOptions}</select></label>
    <label>slug فريد<input name="slug" required maxlength="150" pattern="[a-zA-Z0-9\u0600-\u06FF-]+" value="${escapeHtml(product?.slug || '')}" placeholder="يُنشأ من الاسم"></label>
    <label>ترتيب العرض<input name="sort_order" type="number" step="1" value="${escapeHtml(product?.sort_order ?? product?.display_order ?? 0)}"></label>
    <label class="check-field"><input name="is_available" type="checkbox" ${product?.is_available !== false ? 'checked' : ''}><span>المنتج متاح للعرض والطلب</span></label>
    <label class="check-field"><input name="is_popular" type="checkbox" ${product?.is_popular ? 'checked' : ''}><span>عرضه ضمن الأكثر طلباً</span></label>
    ${product?.image_url ? '<button class="small-button" type="button" id="unlink-product-image">إزالة صورة المنتج</button>' : ''}
    <button class="button button-primary" type="submit">${product ? 'حفظ التعديلات' : 'إضافة المنتج'}</button>
  </form>`);
  const form = dialog.querySelector('#product-form');
  const nameInput = form.elements.name;
  nameInput.addEventListener('input', () => {
    if (!product || !form.elements.slug.dataset.edited) form.elements.slug.value = slugify(nameInput.value);
  });
  form.elements.slug.addEventListener('input', () => { form.elements.slug.dataset.edited = 'true'; });
  dialog.querySelector('#unlink-product-image')?.addEventListener('click', () => { form.elements.image_url.value = ''; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const fields = new FormData(form);
      const name = String(fields.get('name') || '').trim();
      const slug = String(fields.get('slug') || '').trim();
      if (!name || !slug) throw new Error('اسم المنتج وslug مطلوبان.');
      const duplicate = await supabase.from('products').select('id').eq('slug', slug).limit(1);
      if (duplicate.error) throw duplicate.error;
      if (duplicate.data?.some((row) => String(row.id) !== String(product?.id))) throw new Error('هذا slug مستخدم من قبل. اختر slug مختلفاً.');
      let imageUrl = String(fields.get('image_url') || '').trim() || null;
      const imageFile = fields.get('image_file');
      if (imageFile instanceof File && imageFile.size) imageUrl = await uploadProductImage(imageFile);
      const payload = {
        name,
        description: String(fields.get('description') || '').trim(),
        price: Number(fields.get('price')),
        image_url: imageUrl,
        slug,
        category_id: fields.get('category_id'),
        is_available: fields.get('is_available') === 'on',
        sort_order: Number(fields.get('sort_order') || 0),
        is_popular: fields.get('is_popular') === 'on'
      };
      if (!Number.isFinite(payload.price) || payload.price < 0) throw new Error('أدخل سعراً صحيحاً غير سالب.');
      const result = product
        ? await supabase.from('products').update(payload).eq('id', product.id)
        : await supabase.from('products').insert(payload);
      if (result.error) throw result.error;
      dialog.close();
      notify(product ? 'تم تحديث المنتج.' : 'تمت إضافة المنتج.');
      await loadProductData();
    } catch (error) {
      showError(error, 'تعذر حفظ المنتج. تحقق من صلاحيات RLS وأسماء أعمدة المنتجات.');
    } finally {
      button.disabled = false;
    }
  });
}

async function deleteProduct(product) {
  if (!product || !window.confirm(`هل تريد حذف المنتج «${product.name}»؟ لن تُحذف صورته من التخزين تلقائياً.`)) return;
  const { error } = await supabase.from('products').delete().eq('id', product.id);
  if (error) return showError(error, 'تعذر حذف المنتج.');
  notify('تم حذف المنتج.');
  try { await loadProductData(); } catch (loadError) { showError(loadError); }
}

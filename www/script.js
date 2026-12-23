import { supabase } from './supabase.js';
const STORE = {
  whatsapp: '967770399011',
  cartKey: 'eanaba-food-cart-v1',
  products: [],
  categories: [],
  activeCategory: '',
  settings: {}
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function safeImageUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(String(value), window.location.href);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

async function loadStoreSettings() {
  const { data, error } = await supabase.from('site_settings').select('settings').eq('id', 1).maybeSingle();
  if (error) {
    console.warn('Store settings are not available yet:', error.message);
    return;
  }

  const settings = data?.settings || {};
  STORE.settings = settings;
  if (settings.appearance && !localStorage.getItem('eanaba-theme')) applyTheme(settings.appearance);
  if (settings.whatsapp) {
    STORE.whatsapp = String(settings.whatsapp).replace(/\D/g, '') || STORE.whatsapp;
    const contactLink = document.querySelector('.contact-whatsapp');
    if (contactLink) {
      contactLink.href = `https://wa.me/${STORE.whatsapp}`;
      const phoneLabel = contactLink.querySelector('strong');
      if (phoneLabel) phoneLabel.textContent = `+${STORE.whatsapp}`;
    }
  }
  if (settings.store_name) {
    document.title = `${settings.store_name} EANABA | طعم البيت.. في كل حبة`;
    document.querySelectorAll('.brand-name strong, .footer-brand').forEach((element) => {
      element.firstChild.textContent = settings.store_name;
    });
  }
  if (settings.store_logo) {
    const logoUrl = safeImageUrl(settings.store_logo);
    if (logoUrl) document.querySelectorAll('.brand-logo').forEach((logo) => { logo.src = logoUrl; });
  }
  if (settings.description) document.querySelector('meta[name="description"]')?.setAttribute('content', settings.description);
  if (settings.working_hours) {
    const hoursLabel = document.querySelector('.contact-place small');
    if (hoursLabel) hoursLabel.textContent = `أوقات العمل: ${settings.working_hours}`;
  }
  const socialContainer = document.querySelector('#social-links');
  if (socialContainer && settings.social_links && typeof settings.social_links === 'object') {
    const socialLabels = { instagram: 'إنستغرام', tiktok: 'تيك توك', facebook: 'فيسبوك', snapchat: 'سناب شات', x: 'إكس' };
    const socialLinks = Object.entries(settings.social_links)
      .filter(([platform, value]) => socialLabels[platform.toLowerCase()] && typeof value === 'string')
      .map(([platform, value]) => {
        try {
          const url = new URL(value);
          if (url.protocol !== 'https:') return '';
          return `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(socialLabels[platform.toLowerCase()])} ↗</a>`;
        } catch { return ''; }
      }).filter(Boolean);
    socialContainer.innerHTML = socialLinks.join('');
    socialContainer.hidden = socialLinks.length === 0;
  }
  if (settings.welcome_message) {
    const intro = document.querySelector('.contact-band > div p');
    if (intro) intro.textContent = settings.welcome_message;
  }
  orderForm.querySelector('.submit-order').disabled = settings.accepting_orders === false;
  if (settings.accepting_orders === false) formMessage.textContent = 'نعتذر، استقبال الطلبات متوقف حالياً.';
  if (settings.delivery_fee != null) {
    const fee = Number(settings.delivery_fee) || 0;
    const summary = document.querySelector('.summary-total > span');
    if (summary) summary.dataset.deliveryFee = String(fee);
  }
}

async function loadProducts() {
  let result = await supabase
    .from('products')
    .select('*, categories!inner(id,name,is_active)')
    .eq('is_available', true)
    .eq('categories.is_active', true)
    .order('sort_order', { ascending: true })
    .order('id');

  if (result.error && /sort_order|is_active|schema cache/i.test(result.error.message || '')) {
    result = await supabase
      .from('products')
      .select('*, categories(name)')
      .eq('is_available', true)
      .order('id');
  }

  const { data, error } = result;

  if (error) {
    console.error('Supabase products error:', error);
    showToast('تعذّر تحميل المنتجات. حاول تحديث الصفحة.');
    return false;
  }

  STORE.products = data.map((item) => {
    const categoryRecord = Array.isArray(item.categories) ? item.categories[0] : item.categories;
    const category = categoryRecord?.name || 'أطباق عنبة';

    return {
      id: item.slug,
      name: item.name,
      category,
      categoryId: item.category_id || categoryRecord?.id || '',
      description: item.description || '',
      price: Number(item.price),
      image: safeImageUrl(item.image_url),
      alt: `صورة ${item.name} من متجر عنبة`,
      badge: item.is_popular ? 'الأكثر طلباً' : '',
      sortOrder: Number(item.sort_order || 0)
    };
  }).filter((product) => product.id && Number.isFinite(product.price) && product.price >= 0);

  STORE.products.sort((first, second) => first.sortOrder - second.sortOrder);

  const categoryMap = new Map();
  STORE.products.forEach((product) => {
    const key = product.categoryId || product.category;
    if (!categoryMap.has(key)) categoryMap.set(key, { id: key, name: product.category });
  });
  STORE.categories = [...categoryMap.values()];
  const categoryResult = await supabase.from('categories').select('id,name,is_active,sort_order').eq('is_active', true).order('sort_order', { ascending: true });
  if (!categoryResult.error && Array.isArray(categoryResult.data)) {
    STORE.categories = categoryResult.data.map((category) => ({ id: category.id, name: category.name }));
  }

  return true;
}
const productGrid = document.querySelector('#product-grid');
const popularGrid = document.querySelector('#popular-grid');
const drawer = document.querySelector('.cart-drawer');
const backdrop = document.querySelector('.drawer-backdrop');
const drawerItems = document.querySelector('#drawer-items');
const drawerEmpty = document.querySelector('.drawer-empty');
const drawerFooter = document.querySelector('.drawer-footer');
const cartCount = document.querySelector('.cart-count');
const bottomCartCount = document.querySelector('.bottom-cart-count');
const bottomNavItems = [...document.querySelectorAll('[data-bottom-nav]')];
const toast = document.querySelector('.toast');
const orderForm = document.querySelector('#order-form');
const formMessage = document.querySelector('#form-message');
const locateButton = document.querySelector('#locate-button');
const locationStatus = document.querySelector('#location-status');
const locationResult = document.querySelector('#location-result');
const deliveryFields = document.querySelector('#delivery-fields');
const fulfillmentHint = document.querySelector('#fulfillment-hint');
const deliveryInputs = [orderForm.elements.district, orderForm.elements.address];
let customerCoordinates = null;
let toastTimer;
let cart = loadCart();
let locationRequestId = 0;

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE.cartKey) || '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter(([id, quantity]) =>
     (!STORE.products.length || STORE.products.some((product) => product.id === id))
    ));
  } catch {
    return {};
  }
}

function saveCart() {
  try {
    localStorage.setItem(STORE.cartKey, JSON.stringify(cart));
  } catch {
    showToast('تعذّر حفظ السلة في هذا المتصفح.');
  }
}

function formatPrice(amount) {
  return `${Number(amount).toLocaleString('ar')} ر.ي`;
}

function renderProductCard(product, compact = false) {
  const image = product.image
    ? `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.alt)}" loading="lazy">`
    : '<div class="image-missing" role="img" aria-label="صورة المنتج غير متوفرة حالياً">الصورة غير متوفرة</div>';
  if (compact) {
    return `<article class="popular-card">${image}<div class="popular-card-copy"><small>${escapeHtml(product.category)}</small><h3>${escapeHtml(product.name)}</h3><p>${escapeHtml(product.description)}</p><div class="popular-price">${formatPrice(product.price)}</div></div><a class="popular-card-arrow" href="#menu" aria-label="اطلب ${escapeHtml(product.name)}">←</a></article>`;
  }
  const quantity = cart[product.id] || 0;
  return `<article class="product-card" data-product-card="${escapeHtml(product.id)}">
    <div class="product-image-wrap">${product.image ? `<img class="product-image" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.alt)}" loading="lazy">` : `<div class="image-missing" role="img" aria-label="${escapeHtml(product.alt)}">${escapeHtml(product.alt.replace(' حالياً', ''))}</div>`}${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ''}</div>
    <div class="product-content"><p class="product-category">${escapeHtml(product.category)}</p><h3>${escapeHtml(product.name)}</h3><p class="product-description">${escapeHtml(product.description)}</p>
      <div class="product-bottom"><span class="product-price">${formatPrice(product.price)}</span>
        <div class="product-controls"><button type="button" class="add-button" data-card-add="${escapeHtml(product.id)}"><span aria-hidden="true">+</span> إضافة للسلة</button><span class="qty-control" aria-label="كمية ${escapeHtml(product.name)}"><span class="card-qty-value" data-card-qty-value="${escapeHtml(product.id)}" aria-live="polite">${quantity.toLocaleString('ar')}</span><button type="button" data-card-qty="-1" data-id="${escapeHtml(product.id)}" aria-label="تقليل كمية ${escapeHtml(product.name)}">−</button></span></div>
      </div>
    </div>
  </article>`;
}

function renderProducts() {
  const filterBar = document.querySelector('#category-filters');
  if (filterBar) {
    filterBar.innerHTML = [
      `<button type="button" class="category-filter${STORE.activeCategory ? '' : ' is-active'}" data-category-filter="">كل الأطباق</button>`,
      ...STORE.categories.map((category) => `<button type="button" class="category-filter${String(STORE.activeCategory) === String(category.id) ? ' is-active' : ''}" data-category-filter="${escapeHtml(category.id)}">${escapeHtml(category.name)}</button>`)
    ].join('');
  }
  const visibleProducts = STORE.activeCategory
    ? STORE.products.filter((product) => String(product.categoryId || product.category) === String(STORE.activeCategory))
    : STORE.products;
  productGrid.innerHTML = visibleProducts.map((product) => renderProductCard(product)).join('');
  popularGrid.innerHTML = STORE.products.filter((product) => product.badge).map((product) => renderProductCard(product, true)).join('');
}

document.querySelector('#category-filters')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-category-filter]');
  if (!button) return;
  STORE.activeCategory = button.dataset.categoryFilter;
  renderProducts();
});

function getCartEntries() {
  return Object.entries(cart).map(([id, quantity]) => ({
    product: STORE.products.find((item) => item.id === id),
    quantity
  })).filter((entry) => entry.product && entry.quantity > 0);
}

function cartTotals() {
  const entries = getCartEntries();
  const subtotal = entries.reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0);
  const fulfillment = orderForm.querySelector('input[name="fulfillment"]:checked')?.value;
  const deliveryFee = fulfillment === 'delivery' ? Math.max(0, Number(STORE.settings.delivery_fee || 0)) : 0;
  return {
    entries,
    count: entries.reduce((sum, entry) => sum + entry.quantity, 0),
    subtotal,
    deliveryFee,
    total: subtotal + deliveryFee
  };
}

function renderCart() {
  const { entries, count, total, deliveryFee } = cartTotals();
  cartCount.textContent = count.toLocaleString('ar');
  bottomCartCount.textContent = count.toLocaleString('ar');
  drawerEmpty.hidden = entries.length > 0;
  drawerFooter.hidden = entries.length === 0;
  drawerItems.innerHTML = entries.map(({ product, quantity }) => `
    <article class="drawer-cart-line" data-cart-line="${product.id}">
      ${product.image ? `<img src="${escapeHtml(product.image)}" alt="">` : '<div class="image-missing cart-image-missing" aria-hidden="true">—</div>'}
      <div class="drawer-line-info"><h3>${escapeHtml(product.name)}</h3><p>${formatPrice(product.price)} للحبة</p>
        <div class="drawer-line-actions"><button type="button" data-change="-1" data-id="${escapeHtml(product.id)}" aria-label="تقليل كمية ${escapeHtml(product.name)}">−</button><span>${quantity.toLocaleString('ar')}</span><button type="button" data-change="1" data-id="${escapeHtml(product.id)}" aria-label="زيادة كمية ${escapeHtml(product.name)}">+</button><button type="button" class="remove-line" data-remove="${escapeHtml(product.id)}">حذف</button></div>
      </div><strong class="drawer-line-total">${formatPrice(product.price * quantity)}</strong>
    </article>`).join('');
  document.querySelector('#drawer-total').textContent = formatPrice(total);

  const checkoutItems = document.querySelector('#checkout-items');
  checkoutItems.innerHTML = entries.length
    ? entries.map(({ product, quantity }) => `<div class="checkout-line"><span>${escapeHtml(product.name)} × ${quantity.toLocaleString('ar')}</span><span>${formatPrice(product.price * quantity)}</span></div>`).join('') + (deliveryFee ? `<div class="checkout-line"><span>رسوم التوصيل</span><span>${formatPrice(deliveryFee)}</span></div>` : '')
    : '<p class="summary-empty">أضيفوا أطباقاً للسلة لعرض ملخص الطلب.</p>';
  document.querySelector('#checkout-total').textContent = formatPrice(total);
  document.querySelector('.summary-count').textContent = `${count.toLocaleString('ar')} ${count === 1 ? 'صنف' : 'أصناف'}`;
  updateCardQuantities();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function addToCart(id, quantity = 1) {
  const product = STORE.products.find((item) => item.id === id);
  if (!product) return;
  const amount = Math.max(1, Math.min(99, Number(quantity) || 1));
  cart[id] = Math.min(99, (cart[id] || 0) + amount);
  saveCart();
  renderCart();
  showToast(`انضاف ${product.name} للسلة`);
}

function changeQuantity(id, amount) {
  if (!cart[id]) return;
  cart[id] = Math.max(0, Math.min(99, cart[id] + amount));
  if (cart[id] === 0) delete cart[id];
  saveCart();
  renderCart();
}

function openCart() {
  backdrop.hidden = false;
  drawer.inert = false;
  drawer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
  setBottomNavigationActive('orders');
  requestAnimationFrame(() => {
    drawer.classList.add('open');
    backdrop.classList.add('visible');
    document.querySelector('.close-cart').focus();
  });
}

function closeCart(returnFocus = true) {
  drawer.classList.remove('open');
  backdrop.classList.remove('visible');
  drawer.setAttribute('aria-hidden', 'true');
  drawer.inert = true;
  document.body.classList.remove('drawer-open');
  updateBottomNavigation();
  setTimeout(() => { backdrop.hidden = true; }, 280);
  if (returnFocus) document.querySelector('.cart-trigger').focus();
}

function setBottomNavigationActive(activeItem) {
  bottomNavItems.forEach((item) => {
    const isActive = item.dataset.bottomNav === activeItem;
    item.classList.toggle('is-active', isActive);
    if (item.dataset.bottomNav === 'orders') {
      item.setAttribute('aria-pressed', String(isActive));
    } else if (isActive) {
      item.setAttribute('aria-current', 'page');
      item.removeAttribute('aria-pressed');
    } else {
      item.removeAttribute('aria-current');
      item.setAttribute('aria-pressed', 'false');
    }
  });
}

function updateBottomNavigation() {
  if (drawer.classList.contains('open')) {
    setBottomNavigationActive('orders');
    return;
  }

  const marker = window.scrollY + window.innerHeight * 0.35;
  const sectionTargets = [
    { id: 'home', nav: 'home' },
    { id: 'popular', nav: 'home' },
    { id: 'menu', nav: 'home' },
    { id: 'checkout', nav: 'orders' },
    { id: 'why-us', nav: 'home' },
    { id: 'contact', nav: 'contact' }
  ];
  let activeItem = 'home';
  sectionTargets.forEach(({ id, nav }) => {
    const section = document.getElementById(id);
    if (section && section.getBoundingClientRect().top + window.scrollY <= marker) activeItem = nav;
  });
  setBottomNavigationActive(activeItem);
}

document.querySelector('.bottom-nav').addEventListener('click', (event) => {
  const button = event.target.closest('[data-bottom-nav]');
  if (!button) return;
  if (button.dataset.bottomNav === 'orders') {
    openCart();
    return;
  }
  const targetId = button.dataset.bottomNav === 'home' ? 'home' : 'contact';
  document.getElementById(targetId).scrollIntoView({ behavior: 'smooth', block: 'start' });
  setBottomNavigationActive(button.dataset.bottomNav);
});

let navigationFrame = 0;
window.addEventListener('scroll', () => {
  if (navigationFrame) return;
  navigationFrame = requestAnimationFrame(() => {
    updateBottomNavigation();
    navigationFrame = 0;
  });
}, { passive: true });
window.addEventListener('resize', updateBottomNavigation);

productGrid.addEventListener('click', (event) => {
  const changeButton = event.target.closest('[data-card-qty]');
  const addButton = event.target.closest('[data-card-add]');
  if (changeButton) {
    changeQuantity(changeButton.dataset.id, Number(changeButton.dataset.cardQty));
  }
  if (addButton) {
    addToCart(addButton.dataset.cardAdd, 1);
  }
});

drawerItems.addEventListener('click', (event) => {
  const changeButton = event.target.closest('[data-change]');
  const removeButton = event.target.closest('[data-remove]');
  if (changeButton) changeQuantity(changeButton.dataset.id, Number(changeButton.dataset.change));
  if (removeButton) changeQuantity(removeButton.dataset.remove, -cart[removeButton.dataset.remove]);
});

document.querySelector('.cart-trigger').addEventListener('click', openCart);
document.querySelector('.close-cart').addEventListener('click', () => closeCart());
backdrop.addEventListener('click', () => closeCart());
document.querySelector('.continue-shopping').addEventListener('click', () => {
  closeCart();
  document.querySelector('#menu').scrollIntoView({ behavior: 'smooth' });
});
document.querySelector('.go-checkout').addEventListener('click', () => {
  closeCart();
  document.querySelector('#checkout').scrollIntoView({ behavior: 'smooth' });
  orderForm.querySelector('[name="customerName"]').focus({ preventScroll: true });
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && drawer.classList.contains('open')) closeCart();
});

const menuToggle = document.querySelector('.menu-toggle');
const mainNav = document.querySelector('.main-nav');
menuToggle.addEventListener('click', () => {
  const isOpen = mainNav.classList.toggle('open');
  menuToggle.setAttribute('aria-expanded', String(isOpen));
});
mainNav.addEventListener('click', (event) => {
  if (event.target.closest('a')) {
    mainNav.classList.remove('open');
    menuToggle.setAttribute('aria-expanded', 'false');
  }
});

function updateFulfillment() {
  const selected = orderForm.querySelector('input[name="fulfillment"]:checked')?.value || '';
  const isDelivery = selected === 'delivery';
  deliveryFields.hidden = !isDelivery;
  deliveryInputs.forEach((input) => {
    input.disabled = !isDelivery;
    input.required = isDelivery;
  });

  if (isDelivery) {
    const deliveryAreas = Array.isArray(STORE.settings.delivery_areas)
      ? STORE.settings.delivery_areas.filter(Boolean).join('، ')
      : String(STORE.settings.delivery_areas || '').trim();
    fulfillmentHint.textContent = deliveryAreas
      ? `التوصيل متاح إلى: ${deliveryAreas}. حدد موقعك عبر Google Maps لإكمال الطلب.`
      : 'حدد موقعك عبر Google Maps لإكمال طلب التوصيل.';
    locateButton.disabled = false;
    locationStatus.textContent = customerCoordinates ? 'تم تحديد موقعك بنجاح. يمكن إعادة تحديده قبل إرسال الطلب.' : 'يجب تحديد الموقع قبل إرسال طلب التوصيل.';
    renderCart();
    return;
  }

  if (selected === 'pickup') {
    fulfillmentHint.textContent = 'تم اختيار الاستلام الذاتي. لن يطلب تحديد موقع التوصيل.';
    locationRequestId += 1;
    customerCoordinates = null;
    locationResult.hidden = true;
    locateButton.disabled = true;
    locationStatus.textContent = 'تحديد الموقع غير مطلوب للاستلام الذاتي.';
  } else {
    fulfillmentHint.textContent = 'اختاروا طريقة استلام الطلب للمتابعة.';
  }
  renderCart();
}

orderForm.querySelectorAll('input[name="fulfillment"]').forEach((input) => input.addEventListener('change', updateFulfillment));
updateFulfillment();

locateButton.addEventListener('click', async () => {
  customerCoordinates = null;
  locationResult.hidden = true;
  locateButton.disabled = true;
  locateButton.innerHTML = 'جارٍ تحديد الموقع…';
  locationStatus.textContent = 'سيطلب المتصفح أو التطبيق إذن الوصول إلى موقعك الحالي…';

  try {
    const capacitorGeolocation = window.Capacitor?.Plugins?.Geolocation;
    let latitude;
    let longitude;

    if (capacitorGeolocation) {
      const permission = await capacitorGeolocation.checkPermissions();
      if (permission.location !== 'granted') {
        const requested = await capacitorGeolocation.requestPermissions();
        if (requested.location !== 'granted') {
          throw { code: 1 };
        }
      }
      const position = await capacitorGeolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
      latitude = position.coords.latitude;
      longitude = position.coords.longitude;
    } else {
      if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
        throw { code: 2 };
      }
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
      });
      latitude = position.coords.latitude;
      longitude = position.coords.longitude;
    }

    customerCoordinates = { latitude, longitude };
    document.querySelector('#latitude-value').textContent = latitude.toFixed(6);
    document.querySelector('#longitude-value').textContent = longitude.toFixed(6);
    document.querySelector('#maps-link').href = `https://www.google.com/maps?q=${latitude},${longitude}`;
    locationResult.hidden = false;
    locationStatus.textContent = 'تم تحديد موقعك بنجاح. يمكن إعادة تحديده قبل إرسال الطلب.';
    locateButton.disabled = false;
    locateButton.innerHTML = 'إعادة تحديد موقعي عبر Google Maps <span aria-hidden="true">↻</span>';
  } catch (error) {
    customerCoordinates = null;
    locationResult.hidden = true;
    locateButton.disabled = false;
    locateButton.innerHTML = 'تحديد موقعي عبر Google Maps <span aria-hidden="true">⌖</span>';
    const messages = {
      1: 'تم رفض إذن الوصول إلى الموقع. سمحوا بالموقع لإكمال طلب التوصيل من إعدادات التطبيق.',
      2: 'تعذّر معرفة موقعك. تأكدوا من تفعيل GPS وخدمات الموقع ثم حاولوا مجدداً.',
      3: 'استغرق تحديد الموقع وقتاً طويلاً. حاولوا مجدداً لإكمال طلب التوصيل.'
    };
    locationStatus.textContent = messages[error?.code] || 'تعذّر تحديد الموقع. حاولوا مجدداً لإكمال طلب التوصيل.';
  }
});

orderForm.addEventListener('input', () => { formMessage.textContent = ''; });
orderForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  formMessage.textContent = '';
  if (!orderForm.reportValidity()) return;
  const phoneDigits = String(orderForm.elements.phone.value).replace(/\D/g, '');
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    formMessage.textContent = 'يرجى إدخال رقم هاتف صحيح من 7 إلى 15 رقماً.';
    orderForm.elements.phone.focus();
    return;
  }
  const { entries, total, subtotal } = cartTotals();
  if (!entries.length) {
    formMessage.textContent = 'أضيفوا طبقاً واحداً على الأقل قبل إرسال الطلب.';
    document.querySelector('#menu').scrollIntoView({ behavior: 'smooth' });
    return;
  }

  const fields = new FormData(orderForm);
  const fulfillment = fields.get('fulfillment');
  if (STORE.settings.accepting_orders === false) {
    formMessage.textContent = 'نعتذر، استقبال الطلبات متوقف حالياً.';
    return;
  }
  const minimumOrder = Number(STORE.settings.minimum_order || 0);
  if (minimumOrder > 0 && subtotal < minimumOrder) {
    formMessage.textContent = `الحد الأدنى للطلب ${formatPrice(minimumOrder)}.`;
    return;
  }
  if (fulfillment === 'delivery' && !customerCoordinates) {
    formMessage.textContent = 'يجب تحديد موقعك عبر Google Maps قبل إرسال طلب التوصيل.';
    locationStatus.textContent = 'حددوا موقعكم عبر Google Maps لإكمال طلب التوصيل.';
    locationStatus.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const itemLines = entries.map(({ product, quantity }) =>
    `• ${product.name} — الكمية: ${quantity} — سعر الحبة: ${product.price} ر.ي — الإجمالي: ${product.price * quantity} ر.ي`
  );
  let deliveryFee = fulfillment === 'delivery' ? Math.max(0, Number(STORE.settings.delivery_fee || 0)) : 0;
  let grandTotal = total;
  let confirmedItems = entries.map(({ product, quantity }) => ({ name: product.name, quantity, price: product.price, total: product.price * quantity }));
  const messageLines = [
    'طلب جديد من متجر عنبة EANABA',
    '',
    `الاسم: ${fields.get('customerName').trim()}`,
    `رقم الهاتف: ${fields.get('phone').trim()}`,
    `طريقة الاستلام: ${fulfillment === 'delivery' ? 'مع التوصيل' : 'بدون توصيل (استلام ذاتي)'}`,
    ...(fulfillment === 'delivery' ? [
      `المنطقة والحي: ${fields.get('district').trim()}`,
      `عنوان التوصيل: ${fields.get('address').trim()}`,
      ...(customerCoordinates ? [`رابط موقع العميل على Google Maps: https://www.google.com/maps?q=${customerCoordinates.latitude},${customerCoordinates.longitude}`] : [])
    ] : []),
    '',
    'الأطباق المطلوبة:',
    ...itemLines,
    '',
    ...(deliveryFee ? [`رسوم التوصيل: ${deliveryFee} ريال يمني`] : []),
    `الإجمالي التقديري: ${grandTotal} ريال يمني`,
    `ملاحظات: ${fields.get('notes').trim() || 'لا توجد'}`,
    '',
    'أعلم أن الطلب لا يتأكد إلا بعد إرسال الرسالة وموافقة المتجر.'
  ];

  let savedOrderNumber = '';
  const submitButton = orderForm.querySelector('.submit-order');
  submitButton.disabled = true;
  submitButton.querySelector('span').textContent = 'جارٍ حفظ الطلب…';
  try {
    const { data: savedOrder, error: saveError } = await supabase.functions.invoke('create-order', {
      body: {
        customer_name: String(fields.get('customerName')).trim(),
        phone: String(fields.get('phone')).trim(),
        fulfillment,
        district: fields.get('district'),
        address: fields.get('address'),
        latitude: customerCoordinates?.latitude,
        longitude: customerCoordinates?.longitude,
        notes: fields.get('notes'),
        items: entries.map(({ product, quantity }) => ({ slug: product.id, quantity }))
      }
    });
    if (saveError) throw saveError;
    savedOrderNumber = savedOrder?.order_number || '';
    if (Number.isFinite(Number(savedOrder?.delivery_fee))) deliveryFee = Number(savedOrder.delivery_fee);
    if (Number.isFinite(Number(savedOrder?.total))) grandTotal = Number(savedOrder.total);
    if (Array.isArray(savedOrder?.items)) confirmedItems = savedOrder.items;
    const itemsHeadingIndex = messageLines.indexOf('الأطباق المطلوبة:');
    if (itemsHeadingIndex >= 0) {
      messageLines.splice(itemsHeadingIndex + 1, itemLines.length,
        ...confirmedItems.map((item) => `• ${item.name} — الكمية: ${item.quantity} — سعر الحبة: ${item.price} ر.ي — الإجمالي: ${item.total} ر.ي`));
    }
    const deliveryLine = messageLines.findIndex((line) => line.startsWith('رسوم التوصيل:'));
    if (deliveryLine >= 0) messageLines[deliveryLine] = `رسوم التوصيل: ${deliveryFee} ريال يمني`;
    const totalLine = messageLines.findIndex((line) => line.startsWith('الإجمالي التقديري:'));
    if (totalLine >= 0) messageLines[totalLine] = `الإجمالي التقديري: ${grandTotal} ريال يمني`;
    if (savedOrderNumber) messageLines.splice(1, 0, `رقم الطلب: ${savedOrderNumber}`);
  } catch (error) {
    console.error('Order could not be saved:', error);
    showToast('تعذر حفظ الطلب في النظام؛ سنفتح واتساب لإرساله يدوياً.');
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector('span').textContent = 'إرسال الطلب عبر واتساب';
  }

  const message = messageLines.join('\n');

  const whatsappUrl = `https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(message)}`;
  openExternalUrl(whatsappUrl);
  formMessage.textContent = savedOrderNumber
    ? `تم حفظ الطلب ${savedOrderNumber}. فتحنا واتساب لإرسال تفاصيله، ولا يتأكد إلا بعد موافقة المتجر.`
    : 'فتحنا واتساب برسالة الطلب. لم يتأكد حفظه في النظام؛ أرسلوا الرسالة وانتظروا موافقة المتجر.';
});

const themeToggle = document.querySelector('.theme-toggle');
const themeIcon = document.querySelector('.theme-icon');

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark-theme', isDark);
  document.body.classList.toggle('dark-theme', isDark);
  themeIcon.textContent = isDark ? '☀️' : '🌙';
  themeToggle.setAttribute('aria-label', isDark ? 'تفعيل الوضع النهاري' : 'تفعيل الوضع الليلي');
  themeToggle.setAttribute('title', isDark ? 'الوضع النهاري' : 'الوضع الليلي');
}

applyTheme(localStorage.getItem('eanaba-theme') || STORE.settings.appearance || 'dark');

themeToggle.addEventListener('click', () => {
  const isDark = !document.body.classList.contains('dark-theme');
  applyTheme(isDark ? 'dark' : 'light');
  localStorage.setItem('eanaba-theme', isDark ? 'dark' : 'light');
});
document.querySelector('#current-year').textContent = new Date().getFullYear();

async function initializeStore() {
  await loadStoreSettings();
  const loaded = await loadProducts();

  if (!loaded) {
    renderCart();
    updateBottomNavigation();
    return;
  }

  // الاحتفاظ فقط بالمنتجات الموجودة في قاعدة البيانات
  cart = Object.fromEntries(
    Object.entries(cart).filter(([id]) =>
      STORE.products.some((product) => product.id === id)
    )
  );

  saveCart();
  renderProducts();
  renderCart();
  updateBottomNavigation();
  updateCardQuantities();
}

initializeStore();
const storeRealtime = supabase.channel('eanaba-store-updates')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, async () => {
    if (!await loadProducts()) return;
    cart = Object.fromEntries(Object.entries(cart).filter(([id]) => STORE.products.some((product) => product.id === id)));
    saveCart();
    renderProducts();
    renderCart();
  })
  .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, async () => {
    if (!await loadProducts()) return;
    renderProducts();
  })
  .on('postgres_changes', { event: '*', schema: 'public', table: 'site_settings' }, async () => {
    await loadStoreSettings();
  })
  .subscribe((status) => {
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      console.warn('Store realtime is unavailable; reload the page to refresh catalog changes.');
    }
  });
window.addEventListener('beforeunload', () => supabase.removeChannel(storeRealtime), { once: true });
function updateCardQuantities() {
  STORE.products.forEach((product) => {
    const quantityElement = document.querySelector(`[data-card-qty-value="${product.id}"]`);
    if (quantityElement) {
      quantityElement.textContent = (cart[product.id] || 0).toLocaleString('ar');
    }
  });
}

async function openExternalUrl(url) {
  const browser = window.Capacitor?.Plugins?.Browser;
  if (browser) {
    await browser.open({ url, presentationStyle: 'popover' });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

document.addEventListener('click', (event) => {
  const externalLink = event.target.closest('a[href^="https://"], a[href^="http://"]');
  if (externalLink && window.Capacitor?.Plugins?.Browser) {
    event.preventEvent?.();
    event.preventDefault();
    openExternalUrl(externalLink.href);
  }
});
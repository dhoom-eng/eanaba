const STORE = {
  whatsapp: '967770399011',
  cartKey: 'eanaba-food-cart-v1',
  // Prices are sample values only; update this catalog when the final menu/prices are confirmed.
  products: [
    { id: 'stuffed-grape-leaves', name: 'ورق العنب', category: 'الأكثر طلباً', description: 'لفائف ورق عنب محشية بالأرز والبهارات، جاهزة لتزيّن سفرتكم.', price: 3000, image: 'assets/images/grape-leaves.jpg', alt: 'طبق ورق العنب الخاص بمتجر عنبة', badge: 'الأكثر طلباً' },
    { id: 'grape-leaf-fatta', name: 'فتة ورق العنب', category: 'طبق عنبة', description: 'طبقات شهية تجمع ورق العنب مع لمسات الفتة ونكهة بيتية.', price: 2500, image: 'assets/images/grape-fatteh.jpg', alt: 'فتة ورق العنب الخاصة بمتجر عنبة', badge: 'طبق مميز' },
    { id: 'grape-meat', name: 'بطاطس ورق عنب', category: 'طبق عنبة', description: 'بطاطس بنكهة ورق العنب، طبق غني يضيف نكهة مميزة لسفرتكم.', price: 1000, image: null, alt: 'صورة بطاطس ورق عنب غير متوفرة حالياً', badge: 'طبق مميز' },
    { id: 'grape-leaf-indomie', name: 'إندومي بورق العنب', category: 'طبق عنبة', description: 'خلطة مختلفة تجمع الإندومي مع طعم ورق العنب اللذيذ.', price: 1500, image: 'assets/images/indomie-grape.jpg', alt: 'إندومي بورق العنب الخاص بمتجر عنبة', badge: '' }
  ]
};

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
      STORE.products.some((product) => product.id === id) && Number.isInteger(quantity) && quantity > 0 && quantity < 100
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
    ? `<img src="${product.image}" alt="${product.alt}" loading="lazy">`
    : '<div class="image-missing" role="img" aria-label="صورة المنتج غير متوفرة حالياً">الصورة غير متوفرة</div>';
  if (compact) {
    return `<article class="popular-card">${image}<div class="popular-card-copy"><small>${product.category}</small><h3>${product.name}</h3><p>${product.description}</p><div class="popular-price">${formatPrice(product.price)}</div></div><a class="popular-card-arrow" href="#menu" aria-label="اطلب ${product.name}">←</a></article>`;
  }
  const quantity = cart[product.id] || 0;
  return `<article class="product-card" data-product-card="${product.id}">
    <div class="product-image-wrap">${product.image ? `<img class="product-image" src="${product.image}" alt="${product.alt}" loading="lazy">` : `<div class="image-missing" role="img" aria-label="${product.alt}">${product.alt.replace(' حالياً', '')}</div>`}${product.badge ? `<span class="product-badge">${product.badge}</span>` : ''}</div>
    <div class="product-content"><p class="product-category">${product.category}</p><h3>${product.name}</h3><p class="product-description">${product.description}</p>
      <div class="product-bottom"><span class="product-price">${formatPrice(product.price)}</span>
        <div class="product-controls"><button type="button" class="add-button" data-card-add="${product.id}"><span aria-hidden="true">+</span> إضافة للسلة</button><span class="qty-control" aria-label="كمية ${product.name}"><span class="card-qty-value" data-card-qty-value="${product.id}" aria-live="polite">${quantity.toLocaleString('ar')}</span><button type="button" data-card-qty="-1" data-id="${product.id}" aria-label="تقليل كمية ${product.name}">−</button></span></div>
      </div>
    </div>
  </article>`;
}

function renderProducts() {
  productGrid.innerHTML = STORE.products.map((product) => renderProductCard(product)).join('');
  popularGrid.innerHTML = STORE.products.map((product) => renderProductCard(product, true)).join('');
}

function getCartEntries() {
  return Object.entries(cart).map(([id, quantity]) => ({
    product: STORE.products.find((item) => item.id === id),
    quantity
  })).filter((entry) => entry.product && entry.quantity > 0);
}

function cartTotals() {
  const entries = getCartEntries();
  return {
    entries,
    count: entries.reduce((sum, entry) => sum + entry.quantity, 0),
    total: entries.reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0)
  };
}

function renderCart() {
  const { entries, count, total } = cartTotals();
  cartCount.textContent = count.toLocaleString('ar');
  bottomCartCount.textContent = count.toLocaleString('ar');
  drawerEmpty.hidden = entries.length > 0;
  drawerFooter.hidden = entries.length === 0;
  drawerItems.innerHTML = entries.map(({ product, quantity }) => `
    <article class="drawer-cart-line" data-cart-line="${product.id}">
      ${product.image ? `<img src="${product.image}" alt="">` : '<div class="image-missing cart-image-missing" aria-hidden="true">—</div>'}
      <div class="drawer-line-info"><h3>${product.name}</h3><p>${formatPrice(product.price)} للحبة</p>
        <div class="drawer-line-actions"><button type="button" data-change="-1" data-id="${product.id}" aria-label="تقليل كمية ${product.name}">−</button><span>${quantity.toLocaleString('ar')}</span><button type="button" data-change="1" data-id="${product.id}" aria-label="زيادة كمية ${product.name}">+</button><button type="button" class="remove-line" data-remove="${product.id}">حذف</button></div>
      </div><strong class="drawer-line-total">${formatPrice(product.price * quantity)}</strong>
    </article>`).join('');
  document.querySelector('#drawer-total').textContent = formatPrice(total);

  const checkoutItems = document.querySelector('#checkout-items');
  checkoutItems.innerHTML = entries.length
    ? entries.map(({ product, quantity }) => `<div class="checkout-line"><span>${product.name} × ${quantity.toLocaleString('ar')}</span><span>${formatPrice(product.price * quantity)}</span></div>`).join('')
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
    fulfillmentHint.textContent = 'حدد موقعك عبر Google Maps لإكمال طلب التوصيل.';
    locateButton.disabled = false;
    locationStatus.textContent = customerCoordinates ? 'تم تحديد موقعك بنجاح. يمكن إعادة تحديده قبل إرسال الطلب.' : 'يجب تحديد الموقع قبل إرسال طلب التوصيل.';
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
orderForm.addEventListener('submit', (event) => {
  event.preventDefault();
  formMessage.textContent = '';
  if (!orderForm.reportValidity()) return;
  const phoneDigits = String(orderForm.elements.phone.value).replace(/\D/g, '');
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    formMessage.textContent = 'يرجى إدخال رقم هاتف صحيح من 7 إلى 15 رقماً.';
    orderForm.elements.phone.focus();
    return;
  }
  const { entries, total } = cartTotals();
  if (!entries.length) {
    formMessage.textContent = 'أضيفوا طبقاً واحداً على الأقل قبل إرسال الطلب.';
    document.querySelector('#menu').scrollIntoView({ behavior: 'smooth' });
    return;
  }

  const fields = new FormData(orderForm);
  const fulfillment = fields.get('fulfillment');
  if (fulfillment === 'delivery' && !customerCoordinates) {
    formMessage.textContent = 'يجب تحديد موقعك عبر Google Maps قبل إرسال طلب التوصيل.';
    locationStatus.textContent = 'حددوا موقعكم عبر Google Maps لإكمال طلب التوصيل.';
    locationStatus.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const itemLines = entries.map(({ product, quantity }) =>
    `• ${product.name} — الكمية: ${quantity} — سعر الحبة: ${product.price} ر.ي — الإجمالي: ${product.price * quantity} ر.ي`
  );
  const message = [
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
    `الإجمالي التقديري: ${total} ريال يمني`,
    `ملاحظات: ${fields.get('notes').trim() || 'لا توجد'}`,
    '',
    'أعلم أن الطلب لا يتأكد إلا بعد إرسال الرسالة وموافقة المتجر.'
  ].join('\n');

  const whatsappUrl = `https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(message)}`;
  openExternalUrl(whatsappUrl);
  formMessage.textContent = 'فتحنا واتساب برسالة الطلب. أرسلوا الرسالة وانتظروا موافقة المتجر لتأكيد الطلب.';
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

applyTheme('dark');

themeToggle.addEventListener('click', () => {
  const isDark = !document.body.classList.contains('dark-theme');
  applyTheme(isDark ? 'dark' : 'light');
});

document.querySelector('#current-year').textContent = new Date().getFullYear();
renderProducts();
renderCart();
updateBottomNavigation();
updateCardQuantities();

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
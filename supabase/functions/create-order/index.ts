import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/http.ts';

const PHONE_PATTERN = /^[+\d()\s.-]{7,20}$/;
const SLUG_PATTERN = /^[\p{L}\p{N}-]{1,150}$/u;
const MAX_ITEMS = 30;
const MAX_QUANTITY = 99;
const REQUEST_LIMIT = 5;
const WINDOW_SECONDS = 900;

type CartLine = { slug?: unknown; quantity?: unknown };

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anonKey || !serviceKey) return jsonResponse({ error: 'Order service is not configured.' }, 503);

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const hasher = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${Deno.env.get('ORDER_RATE_LIMIT_SALT') || serviceKey}:${ip}`));
    const ipHash = [...new Uint8Array(hasher)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: allowed, error: limitError } = await adminClient.rpc('consume_order_rate_limit', { p_key_hash: ipHash, p_limit: REQUEST_LIMIT, p_window_seconds: WINDOW_SECONDS });
    if (limitError) {
      console.error('order rate limit unavailable:', limitError);
      return jsonResponse({ error: 'Order submission is temporarily unavailable.' }, 503);
    }
    if (allowed !== true) return jsonResponse({ error: 'تم تجاوز عدد محاولات الطلب. حاول مجدداً بعد قليل.' }, 429);

    const body = await request.json();
    const customerName = cleanText(body?.customer_name, 90);
    const phone = cleanText(body?.phone, 20);
    const fulfillment = body?.fulfillment;
    if (customerName.length < 2 || !PHONE_PATTERN.test(phone)) return jsonResponse({ error: 'يرجى التحقق من الاسم ورقم الهاتف.' }, 400);
    if (!['delivery', 'pickup'].includes(fulfillment)) return jsonResponse({ error: 'طريقة الاستلام غير صحيحة.' }, 400);
    const district = cleanText(body?.district, 100);
    const address = cleanText(body?.address, 240);
    if (fulfillment === 'delivery' && (!district || !address)) return jsonResponse({ error: 'المنطقة والعنوان مطلوبان للتوصيل.' }, 400);

    const { data: settingsRow, error: settingsError } = await adminClient.from('site_settings').select('settings').eq('id', 1).maybeSingle();
    if (settingsError) throw settingsError;
    const settings = settingsRow?.settings && typeof settingsRow.settings === 'object' ? settingsRow.settings as Record<string, unknown> : {};
    if (settings.accepting_orders === false) return jsonResponse({ error: 'استقبال الطلبات متوقف حالياً.' }, 409);

    const incoming: CartLine[] = Array.isArray(body?.items) ? body.items.slice(0, MAX_ITEMS) : [];
    if (!incoming.length || body.items.length > MAX_ITEMS) return jsonResponse({ error: 'قائمة المنتجات فارغة أو طويلة.' }, 400);
    const lines = new Map<string, number>();
    for (const item of incoming) {
      const slug = String(item?.slug ?? '');
      const quantity = Number(item?.quantity);
      if (!SLUG_PATTERN.test(slug) || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return jsonResponse({ error: 'أحد عناصر الطلب غير صالح.' }, 400);
      lines.set(slug, (lines.get(slug) || 0) + quantity);
      if (lines.get(slug)! > MAX_QUANTITY) return jsonResponse({ error: 'كمية المنتج تتجاوز الحد المسموح.' }, 400);
    }

    const slugs = [...lines.keys()];
    const { data: products, error: productsError } = await adminClient.from('products').select('name, slug, price, is_available').in('slug', slugs);
    if (productsError) throw productsError;
    const catalog = new Map((products || []).filter((product) => product.is_available === true).map((product) => [product.slug, product]));
    if (catalog.size !== slugs.length) return jsonResponse({ error: 'أحد المنتجات لم يعد متاحاً. حدّث الصفحة ثم حاول مجدداً.' }, 409);

    const items = slugs.map((slug) => {
      const product = catalog.get(slug)!;
      const quantity = lines.get(slug)!;
      const price = Number(product.price);
      if (!Number.isFinite(price) || price < 0) throw new Error('Invalid product price in database.');
      return { slug, name: String(product.name), quantity, price, total: price * quantity };
    });
    const subtotal = items.reduce((sum, item) => sum + item.total, 0);
    const minimumOrder = Math.max(0, Number(settings.minimum_order || 0));
    if (!Number.isFinite(minimumOrder)) throw new Error('Invalid minimum order setting.');
    if (subtotal < minimumOrder) return jsonResponse({ error: `الحد الأدنى للطلب هو ${minimumOrder}.` }, 400);
    const deliveryFee = fulfillment === 'delivery' ? Math.max(0, Number(settings.delivery_fee || 0)) : 0;
    if (!Number.isFinite(deliveryFee)) throw new Error('Invalid delivery fee setting.');
    const total = subtotal + deliveryFee;
    const orderNumber = `ANB-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const latitude = Number(body?.latitude);
    const longitude = Number(body?.longitude);
    const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
    if (fulfillment === 'delivery' && !hasCoordinates) return jsonResponse({ error: 'موقع العميل مطلوب للتوصيل.' }, 400);

    const payload = {
      order_number: orderNumber,
      customer_name: customerName,
      phone,
      fulfillment,
      district: fulfillment === 'delivery' ? district : null,
      address: fulfillment === 'delivery' ? address : null,
      latitude: fulfillment === 'delivery' && hasCoordinates ? latitude : null,
      longitude: fulfillment === 'delivery' && hasCoordinates ? longitude : null,
      notes: cleanText(body?.notes, 300) || null,
      items,
      subtotal,
      delivery_fee: deliveryFee,
      total,
      status: 'new',
    };

    const { data: created, error: insertError } = await adminClient.from('orders').insert(payload).select('order_number, status, total').single();
    if (insertError) throw insertError;
    return jsonResponse({ order_number: created.order_number, status: created.status, subtotal, delivery_fee: deliveryFee, total: created.total, items }, 201);
  } catch (error) {
    console.error('create-order function error:', error);
    return jsonResponse({ error: 'تعذر حفظ الطلب الآن. حاول مجدداً أو تواصل عبر واتساب.' }, 500);
  }
});

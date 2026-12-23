import { supabase } from '../../supabase.js';
import { notify, showError } from './ui.js';

const form = () => document.querySelector('#settings-form');

export async function loadSettings() {
  const { data, error } = await supabase.from('site_settings').select('settings').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (!data?.settings) return null;
  const settings = data.settings;
  for (const [key, value] of Object.entries(settings)) {
    const input = form().elements.namedItem(key);
    if (!input) continue;
    if (input.type === 'checkbox') input.checked = value === true;
    else if (key === 'social_links') input.value = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    else input.value = value ?? '';
  }
  return settings;
}

export function bindSettingsEvents() {
  form().addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form().querySelector('[type="submit"]');
    const message = document.querySelector('#settings-message');
    submit.disabled = true;
    message.textContent = 'جارٍ الحفظ…';
    try {
      const fields = new FormData(form());
      const settings = Object.fromEntries([...fields.entries()].filter(([key]) => key !== 'social_links'));
      settings.accepting_orders = fields.get('accepting_orders') === 'on';
      settings.minimum_order = Number(fields.get('minimum_order') || 0);
      settings.delivery_fee = Number(fields.get('delivery_fee') || 0);
      settings.delivery_areas = String(fields.get('delivery_areas') || '').split(/[،,\n]/).map((part) => part.trim()).filter(Boolean);
      try { settings.social_links = JSON.parse(String(fields.get('social_links') || '{}')); }
      catch { throw new Error('روابط التواصل يجب أن تكون بصيغة JSON صحيحة.'); }
      if (settings.minimum_order < 0 || settings.delivery_fee < 0) throw new Error('المبالغ لا يمكن أن تكون سالبة.');
      const { error } = await supabase.from('site_settings').upsert({ id: 1, settings, updated_at: new Date().toISOString() }, { onConflict: 'id' });
      if (error) throw error;
      message.textContent = 'تم الحفظ.';
      notify('تم حفظ إعدادات المتجر.');
    } catch (error) {
      message.textContent = '';
      showError(error, 'تعذر حفظ إعدادات المتجر.');
    } finally { submit.disabled = false; }
  });
}

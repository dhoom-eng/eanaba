import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { getBearer, hasPermission, jsonResponse } from './http.ts';

export type AdminContext = {
  user: { id: string; email?: string };
  admin: { role: string; is_active: boolean; permissions?: Record<string, unknown> };
  client: SupabaseClient;
  elevated: SupabaseClient;
};

export async function requireAdmin(request: Request, permission: string): Promise<AdminContext | Response> {
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const token = getBearer(request);
  if (!url || !anonKey || !serviceKey || !token) return jsonResponse({ error: 'Missing server configuration or session.' }, 401);

  const client = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) return jsonResponse({ error: 'A valid session is required.' }, 401);

  const elevated = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: admin, error: adminError } = await elevated.from('admin_users').select('*').eq('user_id', userData.user.id).maybeSingle();
  if (adminError || !admin || admin.is_active !== true) return jsonResponse({ error: 'Active admin access is required.' }, 403);
  if (!hasPermission(admin, permission)) return jsonResponse({ error: 'Insufficient permission.' }, 403);
  return { user: userData.user, admin, client, elevated };
}

export function isResponse(value: AdminContext | Response): value is Response {
  return value instanceof Response;
}

export const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ADMIN_ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export function getBearer(request: Request): string | null {
  const header = request.headers.get('Authorization') ?? '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

export const rolePermissions: Record<string, string[]> = {
  super_admin: ['*'],
  admin: ['products.read', 'products.manage', 'products.delete', 'categories.read', 'categories.manage', 'categories.delete', 'orders.read', 'orders.manage', 'media.read', 'media.manage', 'settings.read', 'settings.manage', 'users.read', 'users.manage', 'activity.read'],
  manager: ['products.read', 'products.manage', 'products.delete', 'categories.read', 'categories.manage', 'orders.read', 'orders.manage', 'media.read', 'media.manage', 'activity.read'],
  editor: ['products.read', 'products.manage', 'categories.read', 'media.read', 'media.manage'],
  orders_manager: ['orders.read', 'orders.manage'],
};

export function hasPermission(admin: { role: string; permissions?: Record<string, unknown> }, permission: string): boolean {
  if (admin.role === 'super_admin') return true;
  if (typeof admin.permissions?.[permission] === 'boolean') return admin.permissions[permission] === true;
  const grants = rolePermissions[admin.role] ?? [];
  return grants.includes('*') || grants.includes(permission);
}

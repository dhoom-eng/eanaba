import { corsHeaders, jsonResponse } from '../_shared/http.ts';
import { isResponse, requireAdmin } from '../_shared/admin.ts';

const ROLES = new Set(['admin', 'manager', 'editor', 'orders_manager', 'super_admin']);

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);
  try {
    const context = await requireAdmin(request, 'users.manage');
    if (isResponse(context)) return context;
    const body = await request.json();
    const action = String(body?.action || '');

    if (!['list', 'invite'].includes(action) && context.admin.role !== 'super_admin' && context.admin.role !== 'admin') {
      return jsonResponse({ error: 'Only an Admin or Super Admin may manage staff accounts.' }, 403);
    }

    if (action === 'list') {
      const [{ data: admins, error: adminsError }, { data: authData, error: authError }] = await Promise.all([
        context.elevated.from('admin_users').select('user_id, role, is_active, permissions, created_at, updated_at').order('created_at', { ascending: false }),
        context.elevated.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      ]);
      if (adminsError) throw adminsError;
      if (authError) throw authError;
      const byId = new Map((authData.users || []).map((user) => [user.id, user]));
      const users = (admins || []).map((admin) => {
        const user = byId.get(admin.user_id);
        return { id: admin.user_id, user_id: admin.user_id, email: user?.email ?? '', role: admin.role, is_active: admin.is_active, permissions: admin.permissions, created_at: admin.created_at, last_sign_in_at: user?.last_sign_in_at ?? null };
      });
      return jsonResponse({ users });
    }

    if (action === 'invite') {
      const email = String(body?.email || '').trim().toLowerCase();
      const role = String(body?.role || 'editor');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return jsonResponse({ error: 'Invalid email address.' }, 400);
      if (!ROLES.has(role) || role === 'super_admin') return jsonResponse({ error: 'Invalid role.' }, 400);
      const redirectTo = Deno.env.get('ADMIN_INVITE_REDIRECT_URL');
      const { data, error } = await context.elevated.auth.admin.inviteUserByEmail(email, redirectTo ? { redirectTo } : undefined);
      if (error) throw error;
      const { error: insertError } = await context.elevated.from('admin_users').insert({ user_id: data.user.id, role, is_active: true, permissions: {} });
      if (insertError) throw insertError;
      const { error: auditError } = await context.elevated.from('admin_activity').insert({ actor_id: context.user.id, actor_email: context.user.email, action: 'invite', entity_type: 'admin_users', entity_id: data.user.id, details: { email, role } });
      if (auditError) throw auditError;
      return jsonResponse({ ok: true, user_id: data.user.id });
    }

    const targetId = String(body?.user_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)) return jsonResponse({ error: 'Invalid user id.' }, 400);
    if (targetId === context.user.id) return jsonResponse({ error: 'You cannot change your own role or active status.' }, 400);

    const { data: target, error: targetError } = await context.elevated.from('admin_users').select('user_id, role, is_active').eq('user_id', targetId).maybeSingle();
    if (targetError) throw targetError;
    if (!target) return jsonResponse({ error: 'Admin user not found.' }, 404);

    if (action === 'set-role') {
      const role = String(body?.role || '');
      if (!ROLES.has(role)) return jsonResponse({ error: 'Invalid role.' }, 400);
      if ((target.role === 'super_admin' || role === 'super_admin') && context.admin.role !== 'super_admin') return jsonResponse({ error: 'Only a Super Admin may assign or change a Super Admin role.' }, 403);
      const { error } = await context.elevated.from('admin_users').update({ role, permissions: {}, updated_at: new Date().toISOString() }).eq('user_id', targetId);
      if (error) throw error;
      const { error: auditError } = await context.elevated.from('admin_activity').insert({ actor_id: context.user.id, actor_email: context.user.email, action: 'set-role', entity_type: 'admin_users', entity_id: targetId, details: { role_before: target.role, role_after: role } });
      if (auditError) throw auditError;
      return jsonResponse({ ok: true });
    }

    if (action === 'set-email') {
      const email = String(body?.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return jsonResponse({ error: 'Invalid email address.' }, 400);
      const { data: updated, error } = await context.elevated.auth.admin.updateUserById(targetId, { email, email_confirm: false });
      if (error) throw error;
      const { error: auditError } = await context.elevated.from('admin_activity').insert({ actor_id: context.user.id, actor_email: context.user.email, action: 'set-email', entity_type: 'admin_users', entity_id: targetId, details: { email_change_requested: true } });
      if (auditError) throw auditError;
      return jsonResponse({ ok: true, email_change_pending: updated.user?.email !== email });
    }

    if (action === 'set-permissions') {
      if (context.admin.role !== 'super_admin') return jsonResponse({ error: 'Only a Super Admin may change custom permissions.' }, 403);
      const allowed = new Set(['products.read','products.manage','products.delete','categories.read','categories.manage','categories.delete','orders.read','orders.manage','media.read','media.manage','settings.read','settings.manage','users.read','users.manage','activity.read']);
      const permissions = body?.permissions;
      if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions) || Object.entries(permissions).some(([key, value]) => !allowed.has(key) || typeof value !== 'boolean')) {
        return jsonResponse({ error: 'Invalid permission overrides.' }, 400);
      }
      const { error } = await context.elevated.from('admin_users').update({ permissions, updated_at: new Date().toISOString() }).eq('user_id', targetId);
      if (error) throw error;
      const { error: auditError } = await context.elevated.from('admin_activity').insert({ actor_id: context.user.id, actor_email: context.user.email, action: 'set-permissions', entity_type: 'admin_users', entity_id: targetId, details: { permissions } });
      if (auditError) throw auditError;
      return jsonResponse({ ok: true });
    }

    if (action === 'set-active') {
      if (typeof body?.is_active !== 'boolean') return jsonResponse({ error: 'is_active must be boolean.' }, 400);
      if (target.role === 'super_admin' && !body.is_active && context.admin.role !== 'super_admin') return jsonResponse({ error: 'Only a Super Admin may disable another Super Admin.' }, 403);
      const { error } = await context.elevated.from('admin_users').update({ is_active: body.is_active, updated_at: new Date().toISOString() }).eq('user_id', targetId);
      if (error) throw error;
      const { error: auditError } = await context.elevated.from('admin_activity').insert({ actor_id: context.user.id, actor_email: context.user.email, action: 'set-active', entity_type: 'admin_users', entity_id: targetId, details: { is_active: body.is_active } });
      if (auditError) throw auditError;
      return jsonResponse({ ok: true });
    }

    if (action === 'delete') {
      if (target.role === 'super_admin' && context.admin.role !== 'super_admin') return jsonResponse({ error: 'Only a Super Admin may delete another Super Admin.' }, 403);
      const { data: auditEntry, error: auditError } = await context.elevated.from('admin_activity').insert({ actor_id: context.user.id, actor_email: context.user.email, action: 'delete_pending', entity_type: 'admin_users', entity_id: targetId, details: { role: target.role } }).select('id').single();
      if (auditError) throw auditError;
      const { error } = await context.elevated.auth.admin.deleteUser(targetId);
      if (error) {
        await context.elevated.from('admin_activity').update({ action: 'delete_failed', details: { role: target.role, error: error.message } }).eq('id', auditEntry.id);
        throw error;
      }
      const { error: completeAuditError } = await context.elevated.from('admin_activity').update({ action: 'delete', details: { role: target.role, completed: true } }).eq('id', auditEntry.id);
      if (completeAuditError) throw completeAuditError;
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Unsupported action.' }, 400);
  } catch (error) {
    console.error('admin-users function error:', error);
    return jsonResponse({ error: error instanceof Error ? error.message : 'Unexpected server error.' }, 500);
  }
});

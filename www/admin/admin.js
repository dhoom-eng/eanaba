import { supabase } from '../supabase.js';

const loginForm = document.getElementById('login-form');
const loginButton = document.getElementById('login-button');
const loginMessage = document.getElementById('login-message');
const allowedRoles = new Set(['super_admin', 'admin', 'manager', 'editor', 'orders_manager']);

async function findActiveAdministrator(userId) {
    const { data: admin, error } = await supabase
        .from('admin_users')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

    const role = String(admin?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const active = admin?.is_active ?? admin?.active ?? true;
    if (error || !admin || !allowedRoles.has(role) || active !== true) return null;
    return admin;
}

async function restoreAdministratorSession() {
    if (new URLSearchParams(window.location.search).has('access')) return;
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return;
    const { data: userData, error } = await supabase.auth.getUser();
    if (error || !userData.user || !(await findActiveAdministrator(userData.user.id))) {
        await supabase.auth.signOut();
        return;
    }
    window.location.replace('dashboard.html');
}

restoreAdministratorSession();

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    loginButton.disabled = true;
    loginButton.textContent = 'جارٍ تسجيل الدخول...';
    loginMessage.textContent = '';

    try {
        // تسجيل الدخول عبر Supabase
        const { data, error } = await supabase.auth.signInWithPassword({
            email,
            password
        });

        if (error) throw error;

        const admin = await findActiveAdministrator(data.user.id);
        if (!admin) {
            await supabase.auth.signOut();
            throw new Error('الحساب غير مفعّل أو لم يُسند إليه دور إداري صالح.');
        }

        loginMessage.style.color = 'green';
        loginMessage.textContent = 'تم تسجيل الدخول بنجاح!';

        // الانتقال إلى لوحة الإدارة
        window.location.href = 'dashboard.html';

    } catch (error) {
        loginMessage.style.color = 'red';
        loginMessage.textContent = error.message || 'حدث خطأ أثناء تسجيل الدخول.';
    } finally {
        loginButton.disabled = false;
        loginButton.textContent = 'تسجيل الدخول';
    }
});
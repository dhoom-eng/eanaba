-- ANBAH admin console migration (review before applying).
-- This file is intentionally NOT run by the coding agent: the Supabase host
-- could not be resolved during inspection, so the live schema/policies are unknown.

begin;

create extension if not exists pgcrypto;

-- Fail early rather than silently attaching management code to an incompatible schema.
do $$
declare
  missing text;
begin
  if to_regclass('public.products') is null then
    raise exception 'Preflight: public.products is missing; inspect the live project before applying.';
  end if;
  if to_regclass('public.categories') is null then
    raise exception 'Preflight: public.categories is missing; inspect the live project before applying.';
  end if;
  select string_agg(required.column_name, ', ')
    into missing
  from (values ('id'), ('name'), ('description'), ('price'), ('image_url'), ('slug'), ('is_available')) as required(column_name)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'products' and c.column_name = required.column_name
  );
  if missing is not null then
    raise exception 'Preflight: products is missing required columns: %', missing;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='categories' and column_name='id')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='categories' and column_name='name') then
    raise exception 'Preflight: categories must contain id and name columns; inspect before applying.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='products' and column_name='category_id') then
    raise exception 'Preflight: products.category_id is missing. Confirm the actual product-category relationship and adapt the application before applying.';
  end if;
  if not exists (
    select 1
    from pg_constraint fk
    join pg_attribute source_col on source_col.attrelid = fk.conrelid and source_col.attnum = fk.conkey[1]
    join pg_attribute target_col on target_col.attrelid = fk.confrelid and target_col.attnum = fk.confkey[1]
    where fk.contype = 'f' and fk.conrelid = 'public.products'::regclass
      and fk.confrelid = 'public.categories'::regclass
      and source_col.attname = 'category_id' and target_col.attname = 'id'
  ) then
    raise exception 'Preflight: products.category_id has no verified foreign key to categories.id; inspect and adapt before applying.';
  end if;
  if to_regclass('public.admin_users') is not null
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='admin_users' and column_name='user_id') then
    raise exception 'Preflight: existing admin_users table has no user_id column; migrate it manually after review.';
  end if;
end $$;

create unique index if not exists eanaba_products_slug_unique on public.products(slug) where slug is not null;

-- The storefront already queries products and categories. These are additive fields.
alter table public.products add column if not exists sort_order integer not null default 0;
alter table public.products add column if not exists is_popular boolean not null default false;
alter table public.categories add column if not exists sort_order integer not null default 0;
alter table public.categories add column if not exists is_active boolean not null default true;
alter table public.categories add column if not exists image_url text;
alter table public.categories add column if not exists slug text;
create unique index if not exists eanaba_categories_slug_unique on public.categories(slug) where slug is not null;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'editor',
  is_active boolean not null default true,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.admin_users add column if not exists role text not null default 'editor';
alter table public.admin_users add column if not exists is_active boolean not null default true;
alter table public.admin_users add column if not exists permissions jsonb not null default '{}'::jsonb;
alter table public.admin_users add column if not exists created_at timestamptz not null default now();
alter table public.admin_users add column if not exists updated_at timestamptz not null default now();
create unique index if not exists eanaba_admin_users_user_id_unique on public.admin_users(user_id);

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.admin_users'::regclass and conname='admin_users_role_valid') then
    alter table public.admin_users add constraint admin_users_role_valid
      check (role in ('super_admin','admin','manager','editor','orders_manager')) not valid;
  end if;
end $$;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_name text not null,
  phone text not null,
  fulfillment text not null check (fulfillment in ('delivery','pickup')),
  district text,
  address text,
  latitude double precision,
  longitude double precision,
  notes text,
  items jsonb not null default '[]'::jsonb,
  total numeric(12,2) not null default 0 check (total >= 0),
  status text not null default 'new' check (status in ('new','reviewing','preparing','ready','out_for_delivery','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Existing orders tables are preserved. Add compatible columns if a table already exists.
alter table public.orders add column if not exists order_number text;
alter table public.orders add column if not exists customer_name text;
alter table public.orders add column if not exists phone text;
alter table public.orders add column if not exists fulfillment text;
alter table public.orders add column if not exists district text;
alter table public.orders add column if not exists address text;
alter table public.orders add column if not exists latitude double precision;
alter table public.orders add column if not exists longitude double precision;
alter table public.orders add column if not exists notes text;
alter table public.orders add column if not exists items jsonb not null default '[]'::jsonb;
alter table public.orders add column if not exists subtotal numeric(12,2) not null default 0;
alter table public.orders add column if not exists delivery_fee numeric(12,2) not null default 0;
alter table public.orders add column if not exists total numeric(12,2) not null default 0;
alter table public.orders add column if not exists status text not null default 'new';
alter table public.orders add column if not exists created_at timestamptz not null default now();
alter table public.orders add column if not exists updated_at timestamptz not null default now();

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='id') then
    alter table public.orders add column id uuid default gen_random_uuid();
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.orders'::regclass and conname='orders_order_number_unique') then
    create unique index if not exists orders_order_number_unique on public.orders(order_number) where order_number is not null;
  end if;
end $$;

create table if not exists public.site_settings (
  id integer primary key check (id = 1),
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.site_settings (id, settings) values (1, '{}'::jsonb) on conflict (id) do nothing;

create table if not exists public.admin_activity (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.order_rate_limits (
  key_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null default 0,
  updated_at timestamptz not null default now()
);

do $$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename in ('products','categories','admin_users','orders','site_settings','admin_activity','order_rate_limits')
      and policyname not like 'eanaba_%'
  ) then
    raise exception 'Preflight: existing RLS policies were found on managed tables. Review them explicitly before applying ANBAH policies; this migration will not drop unknown policies.';
  end if;
end $$;

create or replace function public.admin_has_permission(required_permission text)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  current_role text;
  custom_permissions jsonb;
  explicit_grant jsonb;
begin
  select au.role, au.permissions into current_role, custom_permissions
  from public.admin_users au
  where au.user_id = auth.uid() and au.is_active = true;
  if current_role is null then return false; end if;
  if current_role = 'super_admin' then return true; end if;
  if jsonb_typeof(custom_permissions) = 'object' and custom_permissions ? required_permission then
    explicit_grant := custom_permissions -> required_permission;
    if jsonb_typeof(explicit_grant) = 'boolean' then return explicit_grant = 'true'::jsonb; end if;
  end if;
  return case required_permission
    when 'products.read' then current_role in ('admin','manager','editor')
    when 'products.manage' then current_role in ('admin','manager','editor')
    when 'products.delete' then current_role in ('admin','manager')
    when 'categories.read' then current_role in ('admin','manager','editor')
    when 'categories.manage' then current_role in ('admin','manager')
    when 'categories.delete' then current_role = 'admin'
    when 'orders.read' then current_role in ('admin','manager','orders_manager')
    when 'orders.manage' then current_role in ('admin','manager','orders_manager')
    when 'media.read' then current_role in ('admin','manager','editor')
    when 'media.manage' then current_role in ('admin','manager','editor')
    when 'settings.read' then current_role in ('admin')
    when 'settings.manage' then current_role = 'admin'
    when 'users.read' then current_role = 'admin'
    when 'users.manage' then current_role = 'admin'
    when 'activity.read' then current_role in ('admin','manager')
    else false
  end;
end;
$$;

create or replace function public.log_admin_activity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  new_row jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  target_row jsonb := case when tg_op = 'DELETE' then old_row else new_row end;
  actor uuid := auth.uid();
  actor_address text;
  safe_details jsonb;
begin
  if actor is not null then select email into actor_address from auth.users where id = actor; end if;
  if actor is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  safe_details := case tg_table_name
    when 'products' then jsonb_build_object('name_before', old_row->>'name', 'name_after', new_row->>'name', 'price_before', old_row->>'price', 'price_after', new_row->>'price', 'availability_before', old_row->>'is_available', 'availability_after', new_row->>'is_available')
    when 'categories' then jsonb_build_object('name_before', old_row->>'name', 'name_after', new_row->>'name')
    when 'orders' then jsonb_build_object('status_before', old_row->>'status', 'status_after', new_row->>'status')
    when 'admin_users' then jsonb_build_object('role_before', old_row->>'role', 'role_after', new_row->>'role', 'is_active', new_row->>'is_active')
    when 'site_settings' then jsonb_build_object('settings_keys_after', (select coalesce(jsonb_agg(setting_key), '[]'::jsonb) from jsonb_object_keys(coalesce(new_row->'settings', '{}'::jsonb)) as keys(setting_key)))
    else '{}'::jsonb
  end;
  insert into public.admin_activity(actor_id, actor_email, action, entity_type, entity_id, details)
  values (actor, actor_address, lower(tg_op), tg_table_name, coalesce(target_row->>'id', target_row->>'user_id'), safe_details);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.guard_last_super_admin()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.role = 'super_admin' and auth.uid() is not null and not public.admin_has_permission('users.super') then
      raise exception 'Only a Super Admin may grant the Super Admin role.' using errcode='42501';
    end if;
    if new.permissions <> '{}'::jsonb and auth.uid() is not null and not public.admin_has_permission('users.super') then
      raise exception 'Only a Super Admin may grant custom permissions.' using errcode='42501';
    end if;
    return new;
  end if;

  if auth.uid() is not null then
    if tg_op = 'UPDATE' then
      if new.permissions is distinct from old.permissions and not public.admin_has_permission('users.super') then
        raise exception 'Only a Super Admin may change custom permissions.' using errcode='42501';
      end if;
      if new.role = 'super_admin' and old.role is distinct from new.role and not public.admin_has_permission('users.super') then
        raise exception 'Only a Super Admin may grant the Super Admin role.' using errcode='42501';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    if old.role = 'super_admin' and old.is_active and
       (select count(*) from public.admin_users where role='super_admin' and is_active) <= 1 then
      raise exception 'The last active Super Admin cannot be removed, demoted, or disabled.' using errcode='23514';
    end if;
    return old;
  end if;

  if old.role = 'super_admin' and old.is_active and
     (new.role <> 'super_admin' or not new.is_active) and
     (select count(*) from public.admin_users where role='super_admin' and is_active) <= 1 then
    raise exception 'The last active Super Admin cannot be removed, demoted, or disabled.' using errcode='23514';
  end if;
  if auth.uid() = old.user_id and
     (old.role is distinct from new.role or old.is_active is distinct from new.is_active) then
    raise exception 'Users cannot change their own role or active status.' using errcode='42501';
  end if;
  return new;
end;
$$;

create or replace function public.consume_order_rate_limit(p_key_hash text, p_limit integer default 5, p_window_seconds integer default 900)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  allowed boolean;
begin
  insert into public.order_rate_limits(key_hash, window_started_at, request_count, updated_at)
  values (p_key_hash, now(), 1, now())
  on conflict (key_hash) do update set
    request_count = case when public.order_rate_limits.window_started_at < now() - make_interval(secs => p_window_seconds) then 1 else public.order_rate_limits.request_count + 1 end,
    window_started_at = case when public.order_rate_limits.window_started_at < now() - make_interval(secs => p_window_seconds) then now() else public.order_rate_limits.window_started_at end,
    updated_at = now();
  select request_count <= p_limit into allowed from public.order_rate_limits where key_hash = p_key_hash;
  return allowed;
end;
$$;

create or replace function public.guard_order_admin_update()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and
     (to_jsonb(new) - array['status','updated_at']) is distinct from (to_jsonb(old) - array['status','updated_at']) then
    raise exception 'Administrators may only update order status through the dashboard.' using errcode='42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.orders'::regclass and conname='eanaba_orders_status_valid') then
    alter table public.orders add constraint eanaba_orders_status_valid
      check (status in ('new','reviewing','preparing','ready','out_for_delivery','completed','cancelled')) not valid;
  end if;
end $$;

-- Remove only our own named policies to keep this migration idempotent.
drop policy if exists eanaba_admin_users_read on public.admin_users;
drop policy if exists eanaba_admin_users_insert on public.admin_users;
drop policy if exists eanaba_admin_users_update on public.admin_users;
drop policy if exists eanaba_admin_users_delete on public.admin_users;
drop policy if exists eanaba_products_public_read on public.products;
drop policy if exists eanaba_products_admin_read on public.products;
drop policy if exists eanaba_products_admin_insert on public.products;
drop policy if exists eanaba_products_admin_update on public.products;
drop policy if exists eanaba_products_admin_delete on public.products;
drop policy if exists eanaba_categories_public_read on public.categories;
drop policy if exists eanaba_categories_admin_read on public.categories;
drop policy if exists eanaba_categories_admin_insert on public.categories;
drop policy if exists eanaba_categories_admin_update on public.categories;
drop policy if exists eanaba_categories_admin_delete on public.categories;
drop policy if exists eanaba_orders_admin_read on public.orders;
drop policy if exists eanaba_orders_admin_update on public.orders;
drop policy if exists eanaba_settings_public_read on public.site_settings;
drop policy if exists eanaba_settings_admin_write on public.site_settings;
drop policy if exists eanaba_activity_admin_read on public.admin_activity;

alter table public.admin_users enable row level security;
alter table public.products enable row level security;
alter table public.categories enable row level security;
alter table public.orders enable row level security;
alter table public.site_settings enable row level security;
alter table public.admin_activity enable row level security;
alter table public.order_rate_limits enable row level security;

create policy eanaba_admin_users_read on public.admin_users for select to authenticated
  using (user_id = auth.uid() or public.admin_has_permission('users.read'));
create policy eanaba_admin_users_insert on public.admin_users for insert to authenticated
  with check (public.admin_has_permission('users.manage') and (role <> 'super_admin' or public.admin_has_permission('users.super')) and (permissions = '{}'::jsonb or public.admin_has_permission('users.super')));
create policy eanaba_admin_users_update on public.admin_users for update to authenticated
  using (user_id <> auth.uid() and public.admin_has_permission('users.manage') and (role <> 'super_admin' or public.admin_has_permission('users.super')))
  with check (user_id <> auth.uid() and (role <> 'super_admin' or public.admin_has_permission('users.super')));
create policy eanaba_admin_users_delete on public.admin_users for delete to authenticated
  using (user_id <> auth.uid() and public.admin_has_permission('users.manage') and (role <> 'super_admin' or public.admin_has_permission('users.super')));

create policy eanaba_products_public_read on public.products for select to anon, authenticated using (is_available = true);
create policy eanaba_products_admin_read on public.products for select to authenticated using (public.admin_has_permission('products.read'));
create policy eanaba_products_admin_insert on public.products for insert to authenticated with check (public.admin_has_permission('products.manage'));
create policy eanaba_products_admin_update on public.products for update to authenticated using (public.admin_has_permission('products.manage')) with check (public.admin_has_permission('products.manage'));
create policy eanaba_products_admin_delete on public.products for delete to authenticated using (public.admin_has_permission('products.delete'));

create policy eanaba_categories_public_read on public.categories for select to anon, authenticated using (is_active = true);
create policy eanaba_categories_admin_read on public.categories for select to authenticated using (public.admin_has_permission('categories.read'));
create policy eanaba_categories_admin_insert on public.categories for insert to authenticated with check (public.admin_has_permission('categories.manage'));
create policy eanaba_categories_admin_update on public.categories for update to authenticated using (public.admin_has_permission('categories.manage')) with check (public.admin_has_permission('categories.manage'));
create policy eanaba_categories_admin_delete on public.categories for delete to authenticated using (public.admin_has_permission('categories.delete'));

create policy eanaba_orders_admin_read on public.orders for select to authenticated using (public.admin_has_permission('orders.read'));
create policy eanaba_orders_admin_update on public.orders for update to authenticated using (public.admin_has_permission('orders.manage')) with check (public.admin_has_permission('orders.manage'));
create policy eanaba_settings_public_read on public.site_settings for select to anon, authenticated using (id = 1);
create policy eanaba_settings_admin_write on public.site_settings for all to authenticated using (public.admin_has_permission('settings.manage')) with check (public.admin_has_permission('settings.manage'));
create policy eanaba_activity_admin_read on public.admin_activity for select to authenticated using (public.admin_has_permission('activity.read'));

grant select on public.products, public.categories, public.site_settings to anon, authenticated;
grant insert, update, delete on public.products, public.categories to authenticated;
grant insert, update, delete on public.site_settings to authenticated;
grant select, insert, update, delete on public.admin_users to authenticated;
grant select, update on public.orders to authenticated;
grant select on public.orders to service_role;
grant insert, update on public.orders to service_role;
grant select, insert on public.admin_activity to service_role;
grant select, insert, update, delete on public.order_rate_limits to service_role;

revoke all on public.order_rate_limits from anon, authenticated;
revoke all on function public.consume_order_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_order_rate_limit(text, integer, integer) to service_role;
revoke all on function public.admin_has_permission(text) from public, anon;
grant execute on function public.admin_has_permission(text) to authenticated, service_role;

-- Event log is append-only for end users; triggers run as the table owner.
revoke insert, update, delete, truncate on public.admin_activity from anon, authenticated;
revoke insert, update, delete on public.order_rate_limits from anon, authenticated;

drop trigger if exists admin_users_last_super_guard on public.admin_users;
create trigger admin_users_last_super_guard before insert or update or delete on public.admin_users
  for each row execute function public.guard_last_super_admin();

drop trigger if exists products_admin_audit on public.products;
create trigger products_admin_audit after insert or update or delete on public.products for each row execute function public.log_admin_activity();
drop trigger if exists categories_admin_audit on public.categories;
create trigger categories_admin_audit after insert or update or delete on public.categories for each row execute function public.log_admin_activity();
drop trigger if exists orders_admin_audit on public.orders;
create trigger orders_admin_audit after insert or update or delete on public.orders for each row execute function public.log_admin_activity();
drop trigger if exists eanaba_orders_update_guard on public.orders;
create trigger eanaba_orders_update_guard before update on public.orders for each row execute function public.guard_order_admin_update();
drop trigger if exists admin_users_admin_audit on public.admin_users;
create trigger admin_users_admin_audit after insert or update or delete on public.admin_users for each row execute function public.log_admin_activity();
drop trigger if exists site_settings_admin_audit on public.site_settings;
create trigger site_settings_admin_audit after insert or update or delete on public.site_settings for each row execute function public.log_admin_activity();

-- Private server-side API only. The public storefront reads images, not bucket object metadata.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('store-media', 'store-media', true, 5242880, array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update set file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'eanaba_store_media_%'
  loop execute format('drop policy %I on storage.objects', p.policyname); end loop;
end $$;
create policy eanaba_store_media_public_read on storage.objects for select to anon, authenticated using (bucket_id='store-media');
create policy eanaba_store_media_admin_insert on storage.objects for insert to authenticated with check (bucket_id='store-media' and public.admin_has_permission('media.manage'));
create policy eanaba_store_media_admin_update on storage.objects for update to authenticated using (bucket_id='store-media' and public.admin_has_permission('media.manage')) with check (bucket_id='store-media' and public.admin_has_permission('media.manage'));
create policy eanaba_store_media_admin_delete on storage.objects for delete to authenticated using (bucket_id='store-media' and public.admin_has_permission('media.manage'));

commit;

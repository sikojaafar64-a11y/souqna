-- ============================================================
--  سوقنا — مخطط قاعدة البيانات على Supabase
--  نفّذ هذا الملف كاملاً مرة واحدة من: Supabase → SQL Editor → New query
-- ============================================================

create extension if not exists pgcrypto;

-- ============================================================
-- 1) الجداول
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  username_lower text generated always as (lower(username)) stored,
  name text not null,
  verified boolean not null default false,
  is_admin boolean not null default false,
  bio text not null default '',
  created_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint,
  constraint profiles_username_format check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  constraint profiles_name_len check (char_length(name) between 2 and 40)
);

create unique index if not exists profiles_username_lower_key
  on public.profiles (username_lower);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  price integer not null check (price > 0),
  category text not null,
  description text not null default '',
  emoji text not null default '📦',
  image text,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  created_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint,
  constraint products_title_len check (char_length(title) between 3 and 80),
  constraint products_desc_len check (char_length(description) <= 1500),
  constraint products_category check (
    category in ('إلكترونيات','منزل ومطبخ','حرف يدوية','أزياء','كتب','أخرى')
  )
);

create index if not exists products_created_idx on public.products (created_at desc);
create index if not exists products_seller_idx on public.products (seller_id);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint,
  updated_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint,
  unique (product_id, user_id)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete set null,
  product_title text not null default 'منتج محذوف',
  product_emoji text not null default '📦',
  product_image text,
  unit_price integer not null check (unit_price >= 0),
  quantity integer not null check (quantity between 1 and 99),
  total integer not null check (total >= 0),
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  address text not null check (char_length(address) <= 300),
  phone text not null check (char_length(phone) <= 30),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending','confirmed','completed','cancelled')),
  created_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint,
  updated_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint
);

create index if not exists orders_buyer_idx on public.orders (buyer_id, created_at desc);
create index if not exists orders_seller_idx on public.orders (seller_id, created_at desc);

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  from_id uuid not null references public.profiles(id) on delete cascade,
  to_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  product_id uuid references public.products(id) on delete set null,
  read boolean not null default false,
  created_at bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint
);

create index if not exists messages_from_idx on public.messages (from_id, created_at desc);
create index if not exists messages_to_idx on public.messages (to_id, created_at desc);

-- ============================================================
-- 2) دوال مساعدة
-- ============================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- أول حساب يُسجّل يصبح مدير المنظمة تلقائياً
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uname text;
  dname text;
  first_user boolean;
begin
  uname := trim(coalesce(new.raw_user_meta_data ->> 'username', ''));
  dname := trim(coalesce(new.raw_user_meta_data ->> 'name', ''));
  if uname = '' or uname !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'bad_username';
  end if;
  if char_length(dname) < 2 then
    dname := uname;
  end if;
  dname := left(dname, 40);

  -- قفل بسيط حتى لا يصبح حسابان مديرين في نفس اللحظة
  perform pg_advisory_xact_lock(921337);
  select not exists (select 1 from public.profiles) into first_user;

  insert into public.profiles (id, username, name, is_admin)
  values (new.id, uname, dname, first_user);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- منع العضو من ترقية نفسه أو تغيير شارة التوثيق
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.is_admin is distinct from old.is_admin
      or new.verified is distinct from old.verified)
     and not public.is_admin() then
    raise exception 'change_not_allowed';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- قواعد تغيير حالة الطلب
create or replace function public.guard_order_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  admin boolean := public.is_admin();
begin
  if not (uid = old.buyer_id or uid = old.seller_id or admin) then
    raise exception 'change_not_allowed';
  end if;

  -- إذا انحذف المنتج نفسه (on delete set null) نسمح بتفريغ المرجع فقط
  if new.product_id is null
     and old.product_id is not null
     and not exists (select 1 from public.products where id = old.product_id) then
    null;
  elsif new.buyer_id <> old.buyer_id
     or new.seller_id <> old.seller_id
     or new.product_id is distinct from old.product_id
     or new.unit_price <> old.unit_price
     or new.quantity <> old.quantity
     or new.total <> old.total then
    if not admin then
      raise exception 'change_not_allowed';
    end if;
  end if;

  if new.status <> old.status then
    if old.status = 'pending' and new.status = 'confirmed'
       and (uid = old.seller_id or admin) then
      null;
    elsif old.status in ('pending','confirmed') and new.status = 'cancelled'
       and (uid = old.buyer_id or uid = old.seller_id or admin) then
      null;
    elsif old.status = 'confirmed' and new.status = 'completed'
       and (uid = old.seller_id or admin) then
      null;
    else
      raise exception 'change_not_allowed';
    end if;
    new.updated_at := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_order_update on public.orders;
create trigger guard_order_update
  before update on public.orders
  for each row execute function public.guard_order_update();

-- لا يمكن تعديل نص رسالة أُرسلت (يُسمح فقط بتعليمها كمقروءة)
create or replace function public.guard_message_update()
returns trigger
language plpgsql
as $$
begin
  if new.body is distinct from old.body
     or new.from_id <> old.from_id
     or new.to_id <> old.to_id
     or new.product_id is distinct from old.product_id
     or new.created_at <> old.created_at then
    raise exception 'change_not_allowed';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_message_update on public.messages;
create trigger guard_message_update
  before update on public.messages
  for each row execute function public.guard_message_update();

-- حذف عضو (مدير فقط) مع كل بياناته
create or replace function public.admin_delete_user(target uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden';
  end if;
  if target = auth.uid() then
    raise exception 'self';
  end if;
  if coalesce((select is_admin from public.profiles where id = target), false) then
    raise exception 'admin';
  end if;
  delete from auth.users where id = target;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- ============================================================
-- 3) العروض (views) التي تقرأها الواجهة
-- ============================================================

drop view if exists public.products_feed;
create view public.products_feed as
select
  p.id, p.title, p.price, p.category, p.description, p.emoji, p.image,
  p.seller_id, p.created_at,
  pr.username as seller_username,
  pr.name     as seller_name,
  pr.verified as seller_verified,
  pr.is_admin as seller_is_admin,
  pr.bio      as seller_bio,
  pr.created_at as seller_created_at,
  coalesce(r.avg_rating, 0) as rating_avg,
  coalesce(r.review_count, 0) as rating_count
from public.products p
join public.profiles pr on pr.id = p.seller_id
left join (
  select product_id,
         round(avg(rating)::numeric, 1) as avg_rating,
         count(*) as review_count
  from public.reviews
  group by product_id
) r on r.product_id = p.id;

alter view public.products_feed set (security_invoker = true);

drop view if exists public.reviews_feed;
create view public.reviews_feed as
select
  r.id, r.product_id, r.user_id, r.rating, r.comment, r.created_at, r.updated_at,
  p.title as product_title,
  pr.username as user_username,
  pr.name     as user_name,
  pr.verified as user_verified,
  pr.is_admin as user_is_admin,
  pr.bio      as user_bio,
  pr.created_at as user_created_at
from public.reviews r
join public.profiles pr on pr.id = r.user_id
left join public.products p on p.id = r.product_id;

alter view public.reviews_feed set (security_invoker = true);

drop view if exists public.orders_feed;
create view public.orders_feed as
select
  o.*,
  b.username as buyer_username,
  b.name     as buyer_name,
  b.verified as buyer_verified,
  b.is_admin as buyer_is_admin,
  b.bio      as buyer_bio,
  b.created_at as buyer_created_at,
  s.username as seller_username,
  s.name     as seller_name,
  s.verified as seller_verified,
  s.is_admin as seller_is_admin,
  s.bio      as seller_bio,
  s.created_at as seller_created_at,
  p.title as cur_product_title,
  p.emoji as cur_product_emoji,
  p.image as cur_product_image
from public.orders o
join public.profiles b on b.id = o.buyer_id
join public.profiles s on s.id = o.seller_id
left join public.products p on p.id = o.product_id;

alter view public.orders_feed set (security_invoker = true);

drop view if exists public.messages_feed;
create view public.messages_feed as
select
  m.*,
  f.username as from_username,
  f.name     as from_name,
  f.verified as from_verified,
  f.is_admin as from_is_admin,
  f.bio      as from_bio,
  f.created_at as from_created_at,
  t.username as to_username,
  t.name     as to_name,
  t.verified as to_verified,
  t.is_admin as to_is_admin,
  t.bio      as to_bio,
  t.created_at as to_created_at,
  p.title as product_title
from public.messages m
join public.profiles f on f.id = m.from_id
join public.profiles t on t.id = m.to_id
left join public.products p on p.id = m.product_id;

alter view public.messages_feed set (security_invoker = true);

drop view if exists public.profile_stats;
create view public.profile_stats as
select
  p.*,
  (select count(*) from public.products x where x.seller_id = p.id) as product_count,
  (select count(*) from public.orders x where x.seller_id = p.id) as sales_count,
  (select count(*) from public.orders x where x.buyer_id = p.id) as orders_count
from public.profiles p;

alter view public.profile_stats set (security_invoker = true);

-- ============================================================
-- 4) الصلاحيات
-- ============================================================

grant usage on schema public to anon, authenticated;

grant select on public.profiles, public.products, public.reviews, public.messages to anon, authenticated;
grant select on public.orders to authenticated;

grant insert, update, delete on public.products, public.reviews to authenticated;
grant insert, update, delete on public.orders to authenticated;
grant insert, update, delete on public.messages to authenticated;
grant update on public.profiles to authenticated;

grant usage, select on all sequences in schema public to authenticated;

grant select on public.products_feed, public.reviews_feed,
  public.profile_stats to anon, authenticated;
grant select on public.orders_feed, public.messages_feed to authenticated;

-- ============================================================
-- 5) أمان الصفوف (RLS)
-- ============================================================

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.reviews  enable row level security;
alter table public.orders   enable row level security;
alter table public.messages enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select to anon, authenticated using (true);

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists products_read on public.products;
create policy products_read on public.products
  for select to anon, authenticated using (true);

drop policy if exists products_insert on public.products;
create policy products_insert on public.products
  for insert to authenticated
  with check (seller_id = auth.uid());

drop policy if exists products_update on public.products;
create policy products_update on public.products
  for update to authenticated
  using (seller_id = auth.uid() or public.is_admin())
  with check (seller_id = auth.uid() or public.is_admin());

drop policy if exists products_delete on public.products;
create policy products_delete on public.products
  for delete to authenticated
  using (seller_id = auth.uid() or public.is_admin());

drop policy if exists reviews_read on public.reviews;
create policy reviews_read on public.reviews
  for select to anon, authenticated using (true);

drop policy if exists reviews_insert on public.reviews;
create policy reviews_insert on public.reviews
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.products p
      where p.id = product_id and p.seller_id <> auth.uid()
    )
  );

drop policy if exists reviews_update on public.reviews;
create policy reviews_update on public.reviews
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.products p
      where p.id = product_id and p.seller_id <> auth.uid()
    )
  );

drop policy if exists reviews_delete on public.reviews;
create policy reviews_delete on public.reviews
  for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders
  for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin());

drop policy if exists orders_insert on public.orders;
create policy orders_insert on public.orders
  for insert to authenticated
  with check (
    buyer_id = auth.uid()
    and status = 'pending'
    and seller_id <> auth.uid()
  );

drop policy if exists orders_update on public.orders;
create policy orders_update on public.orders
  for update to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin())
  with check (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin());

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages
  for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid() or public.is_admin());

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert to authenticated
  with check (from_id = auth.uid() and to_id <> auth.uid());

drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages
  for update to authenticated
  using (to_id = auth.uid())
  with check (to_id = auth.uid());

-- ============================================================
-- 6) الصور (Storage)
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'products', 'products', true, 4194304,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 4194304,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists products_storage_read on storage.objects;
create policy products_storage_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'products');

drop policy if exists products_storage_insert on storage.objects;
create policy products_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists products_storage_update on storage.objects;
create policy products_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'products' and (owner = auth.uid() or public.is_admin()));

drop policy if exists products_storage_delete on storage.objects;
create policy products_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'products' and (owner = auth.uid() or public.is_admin()));

-- ============================================================
-- 7) تحديث ذاكرة PostgREST
-- ============================================================
notify pgrst, 'reload schema';

-- تم ✅

begin;

create or replace function public.is_swift_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

create or replace function public.set_swift_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  company_name text not null default '',
  contact_name text not null default '',
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.designs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null,
  product_name text not null,
  model_asset text,
  model_version text,
  customization jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(customization) = 'object'),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.design_files (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  design_id uuid not null references public.designs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  bucket_id text not null default 'swift-design-files' check (bucket_id = 'swift-design-files'),
  storage_path text not null unique,
  file_kind text not null check (file_kind in ('original_artwork', 'mockup_png')),
  side text not null default 'unspecified' check (side in ('front', 'back', 'left', 'right', 'unspecified')),
  content_type text not null check (content_type in ('image/png', 'image/jpeg', 'image/webp')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 15728640),
  created_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.quote_requests (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  quote_reference text not null unique default ('SSQ-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 10))),
  owner_id uuid not null references auth.users(id) on delete restrict,
  company_name text not null,
  contact_name text not null,
  email text not null,
  status text not null default 'pending_review' check (status in ('pending_review', 'under_review', 'issued', 'accepted', 'rejected', 'cancelled')),
  currency text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$'),
  setup_fee numeric(12, 2) check (setup_fee is null or setup_fee >= 0),
  delivery_charge numeric(12, 2) check (delivery_charge is null or delivery_charge >= 0),
  total_amount numeric(12, 2) check (total_amount is null or total_amount >= 0),
  customer_notes text not null default '',
  requested_at timestamptz not null default pg_catalog.now(),
  issued_at timestamptz,
  accepted_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.quote_items (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  quote_request_id uuid not null references public.quote_requests(id) on delete cascade,
  design_id uuid not null references public.designs(id) on delete restrict,
  product_id text not null,
  product_name text not null,
  quantity integer not null check (quantity >= 1),
  minimum_quantity integer not null default 20 check (minimum_quantity >= 20),
  check (quantity >= minimum_quantity),
  customization jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(customization) = 'object'),
  model_version text,
  unit_price numeric(12, 2) check (unit_price is null or unit_price >= 0),
  setup_fee numeric(12, 2) check (setup_fee is null or setup_fee >= 0),
  created_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.orders (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  order_number text not null unique default ('SSO-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 10))),
  quote_request_id uuid not null unique references public.quote_requests(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'confirmed' check (status in ('confirmed', 'production', 'quality_control', 'ready', 'dispatched', 'completed', 'cancelled')),
  company_name text not null,
  contact_name text not null,
  email text not null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.order_items (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  quote_item_id uuid not null unique references public.quote_items(id) on delete restrict,
  design_id uuid not null references public.designs(id) on delete restrict,
  product_id text not null,
  product_name text not null,
  quantity integer not null check (quantity >= 1),
  customization jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(customization) = 'object'),
  model_version text,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists designs_owner_updated_idx on public.designs (owner_id, updated_at desc);
create index if not exists design_files_design_idx on public.design_files (design_id, file_kind, side);
create index if not exists quote_requests_owner_requested_idx on public.quote_requests (owner_id, requested_at desc);
create index if not exists quote_requests_status_requested_idx on public.quote_requests (status, requested_at desc);
create index if not exists quote_items_request_idx on public.quote_items (quote_request_id);
create index if not exists orders_owner_created_idx on public.orders (owner_id, created_at desc);
create index if not exists order_items_order_idx on public.order_items (order_id);

create or replace function public.handle_swift_user_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, company_name, contact_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'company_name', ''),
    coalesce(new.raw_user_meta_data ->> 'contact_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_swift_user_created on auth.users;
create trigger on_swift_user_created
  after insert on auth.users
  for each row execute function public.handle_swift_user_created();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_swift_updated_at();
drop trigger if exists designs_set_updated_at on public.designs;
create trigger designs_set_updated_at before update on public.designs
  for each row execute function public.set_swift_updated_at();
drop trigger if exists quote_requests_set_updated_at on public.quote_requests;
create trigger quote_requests_set_updated_at before update on public.quote_requests
  for each row execute function public.set_swift_updated_at();
drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at before update on public.orders
  for each row execute function public.set_swift_updated_at();

alter table public.profiles enable row level security;
alter table public.designs enable row level security;
alter table public.design_files enable row level security;
alter table public.quote_requests enable row level security;
alter table public.quote_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

drop policy if exists profiles_read_own_or_admin on public.profiles;
create policy profiles_read_own_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_swift_admin());
drop policy if exists profiles_update_own_or_admin on public.profiles;
create policy profiles_update_own_or_admin on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or public.is_swift_admin())
  with check (id = (select auth.uid()) or public.is_swift_admin());

drop policy if exists designs_read_own_or_admin on public.designs;
create policy designs_read_own_or_admin on public.designs
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_swift_admin());
drop policy if exists designs_insert_own on public.designs;
create policy designs_insert_own on public.designs
  for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists designs_update_own_or_admin on public.designs;
create policy designs_update_own_or_admin on public.designs
  for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_swift_admin())
  with check (owner_id = (select auth.uid()) or public.is_swift_admin());

drop policy if exists design_files_read_own_or_admin on public.design_files;
create policy design_files_read_own_or_admin on public.design_files
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_swift_admin());
drop policy if exists design_files_insert_for_own_design on public.design_files;
create policy design_files_insert_for_own_design on public.design_files
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.designs d
      where d.id = design_id and d.owner_id = (select auth.uid())
    )
  );
drop policy if exists design_files_update_own_or_admin on public.design_files;
create policy design_files_update_own_or_admin on public.design_files
  for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_swift_admin())
  with check (owner_id = (select auth.uid()) or public.is_swift_admin());

drop policy if exists quote_requests_read_own_or_admin on public.quote_requests;
create policy quote_requests_read_own_or_admin on public.quote_requests
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_swift_admin());
drop policy if exists quote_requests_insert_own on public.quote_requests;
create policy quote_requests_insert_own on public.quote_requests
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and status = 'pending_review'
    and setup_fee is null
    and delivery_charge is null
    and total_amount is null
    and issued_at is null
    and accepted_at is null
    and expires_at is null
  );
drop policy if exists quote_requests_update_admin on public.quote_requests;
create policy quote_requests_update_admin on public.quote_requests
  for update to authenticated
  using (public.is_swift_admin()) with check (public.is_swift_admin());

drop policy if exists quote_items_read_own_or_admin on public.quote_items;
create policy quote_items_read_own_or_admin on public.quote_items
  for select to authenticated
  using (
    public.is_swift_admin()
    or exists (
      select 1 from public.quote_requests q
      where q.id = quote_request_id and q.owner_id = (select auth.uid())
    )
  );
drop policy if exists quote_items_insert_for_own_quote on public.quote_items;
create policy quote_items_insert_for_own_quote on public.quote_items
  for insert to authenticated
  with check (
    exists (
      select 1 from public.quote_requests q
      where q.id = quote_request_id and q.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.designs d
      where d.id = design_id and d.owner_id = (select auth.uid())
    )
    and minimum_quantity >= 20
    and quantity >= minimum_quantity
    and unit_price is null
    and setup_fee is null
  );
drop policy if exists quote_items_update_admin on public.quote_items;
create policy quote_items_update_admin on public.quote_items
  for update to authenticated
  using (public.is_swift_admin()) with check (public.is_swift_admin());

drop policy if exists orders_read_own_or_admin on public.orders;
create policy orders_read_own_or_admin on public.orders
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_swift_admin());
drop policy if exists orders_update_admin on public.orders;
create policy orders_update_admin on public.orders
  for update to authenticated
  using (public.is_swift_admin()) with check (public.is_swift_admin());

drop policy if exists order_items_read_own_or_admin on public.order_items;
create policy order_items_read_own_or_admin on public.order_items
  for select to authenticated
  using (
    public.is_swift_admin()
    or exists (
      select 1 from public.orders o
      where o.id = order_id and o.owner_id = (select auth.uid())
    )
  );
drop policy if exists order_items_update_admin on public.order_items;
create policy order_items_update_admin on public.order_items
  for update to authenticated
  using (public.is_swift_admin()) with check (public.is_swift_admin());

drop policy if exists swift_design_objects_read_own_or_admin on storage.objects;
create policy swift_design_objects_read_own_or_admin on storage.objects
  for select to authenticated
  using (
    bucket_id = 'swift-design-files'
    and ((storage.foldername(name))[1] = (select auth.uid()::text) or public.is_swift_admin())
  );
drop policy if exists swift_design_objects_insert_own on storage.objects;
create policy swift_design_objects_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'swift-design-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
drop policy if exists swift_design_objects_update_own_or_admin on storage.objects;
create policy swift_design_objects_update_own_or_admin on storage.objects
  for update to authenticated
  using (
    bucket_id = 'swift-design-files'
    and ((storage.foldername(name))[1] = (select auth.uid()::text) or public.is_swift_admin())
  )
  with check (
    bucket_id = 'swift-design-files'
    and ((storage.foldername(name))[1] = (select auth.uid()::text) or public.is_swift_admin())
  );
drop policy if exists swift_design_objects_delete_own_or_admin on storage.objects;
create policy swift_design_objects_delete_own_or_admin on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'swift-design-files'
    and ((storage.foldername(name))[1] = (select auth.uid()::text) or public.is_swift_admin())
  );

create or replace function public.accept_swift_quote(p_quote_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quote_requests%rowtype;
  v_order_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select q.* into v_quote
  from public.quote_requests q
  where q.id = p_quote_id
  for update;

  if not found or v_quote.owner_id <> (select auth.uid()) then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;
  if v_quote.status <> 'issued' then
    raise exception 'This quote is not ready to accept' using errcode = '22023';
  end if;
  if v_quote.expires_at is not null and v_quote.expires_at < pg_catalog.now() then
    raise exception 'This quote has expired' using errcode = '22023';
  end if;

  insert into public.orders (quote_request_id, owner_id, company_name, contact_name, email)
  values (v_quote.id, v_quote.owner_id, v_quote.company_name, v_quote.contact_name, v_quote.email)
  returning id into v_order_id;

  insert into public.order_items (order_id, quote_item_id, design_id, product_id, product_name, quantity, customization, model_version)
  select v_order_id, qi.id, qi.design_id, qi.product_id, qi.product_name, qi.quantity, qi.customization, qi.model_version
  from public.quote_items qi
  where qi.quote_request_id = p_quote_id;

  if not found then
    raise exception 'The quote has no items' using errcode = '22023';
  end if;

  update public.quote_requests
  set status = 'accepted', accepted_at = pg_catalog.now()
  where id = p_quote_id;

  return v_order_id;
end;
$$;

revoke all on function public.is_swift_admin() from public;
revoke all on function public.set_swift_updated_at() from public;
revoke all on function public.handle_swift_user_created() from public;
revoke all on function public.accept_swift_quote(uuid) from public;
grant execute on function public.is_swift_admin() to authenticated, service_role;
grant execute on function public.accept_swift_quote(uuid) to authenticated;

grant usage on schema public to authenticated;
grant select, update (company_name, contact_name) on public.profiles to authenticated;
grant select, insert, update on public.designs to authenticated;
grant select, insert, update on public.design_files to authenticated;
grant select, insert, update on public.quote_requests to authenticated;
grant select, insert, update on public.quote_items to authenticated;
grant select, update on public.orders to authenticated;
grant select, update on public.order_items to authenticated;

commit;


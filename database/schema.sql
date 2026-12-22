-- ============================================================================
-- WANO⛩️STORE — Supabase / PostgreSQL schema (v2)
-- Apply this file in the SQL Editor of a NEW Supabase project.
--
-- Security model:
--   * No browser access to private tables.
--   * The Vercel server API uses SUPABASE_SERVICE_ROLE_KEY only on the server.
--   * Member/admin codes are stored as bcrypt hashes, never as plain text.
--   * All Nova balance mutations are database transactions with audit records.
--
-- Product rules represented here:
--   * No member-to-member Nova transfer table/function.
--   * No stock/inventory quantity tracking.
--   * Active members only receive weekly salaries.
--   * Purchases and salary payouts cannot make a balance negative.
-- ============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- Admin accounts ----------
-- Add the first manager manually after the schema is installed (see README).
create table if not exists public.admin_accounts (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  display_name text not null check (length(btrim(display_name)) > 0),
  password_hash text not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE','INACTIVE')),
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admin_username_format check (username = lower(btrim(username)) and length(username) between 3 and 40)
);

-- ---------- Members ----------
create sequence if not exists public.members_member_number_seq;

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  member_number bigint not null default nextval('public.members_member_number_seq'),
  name text not null check (length(btrim(name)) > 0),
  member_code_hash text not null,
  role text not null default 'MEMBER' check (role in ('MEMBER','SUPERVISOR')),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','INACTIVE')),
  weekly_salary_nova numeric(14,2) not null default 0 check (weekly_salary_nova >= 0),
  balance_nova numeric(14,2) not null default 0 check (balance_nova >= 0),
  supervisor_appointed_by uuid references public.admin_accounts(id) on delete set null,
  supervisor_appointed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint members_member_number_unique unique (member_number)
);

alter sequence public.members_member_number_seq owned by public.members.member_number;
alter table public.members add column if not exists member_number bigint;
alter table public.members alter column member_number set default nextval('public.members_member_number_seq');
update public.members set member_number = nextval('public.members_member_number_seq') where member_number is null;
alter table public.members alter column member_number set not null;
create unique index if not exists members_member_number_uidx on public.members(member_number);
select setval('public.members_member_number_seq', greatest(coalesce((select max(member_number) from public.members), 0) + 1, 1), false);

-- Normalize the appointing-admin foreign key even if an earlier draft schema
-- was applied: it must point to admin_accounts, not back to members.
alter table public.members drop constraint if exists members_supervisor_appointed_by_fkey;
alter table public.members
  add constraint members_supervisor_appointed_by_fkey
  foreign key (supervisor_appointed_by) references public.admin_accounts(id) on delete set null;

-- ---------- Store products / offers ----------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  description text not null default '',
  price_nova numeric(14,2) not null check (price_nova >= 0),
  rarity text not null default 'عادي',
  validity_days integer not null default 30 check (validity_days > 0),
  offer_start timestamptz not null,
  offer_end timestamptz not null,
  image_path text,
  is_nova_special boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  updated_by text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint products_offer_range check (offer_end > offer_start)
);

create index if not exists products_active_offer_idx
  on public.products (is_active, offer_start, offer_end, sort_order);

-- ---------- Purchases ----------
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  price_nova numeric(14,2) not null check (price_nova >= 0),
  purchased_at timestamptz not null default now(),
  expires_at timestamptz not null,
  whatsapp_confirmed boolean not null default false,
  whatsapp_confirmed_by text,
  whatsapp_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint purchases_expiry_after_purchase check (expires_at >= purchased_at),
  constraint purchases_whatsapp_state check (
    (whatsapp_confirmed = false and whatsapp_confirmed_at is null)
    or (whatsapp_confirmed = true and whatsapp_confirmed_at is not null)
  )
);

create index if not exists purchases_member_date_idx
  on public.purchases (member_id, purchased_at desc);
create index if not exists purchases_whatsapp_pending_idx
  on public.purchases (whatsapp_confirmed, purchased_at desc);

-- ---------- Nova balance ledger ----------
create table if not exists public.transaction_logs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  transaction_type text not null check (transaction_type in ('CREDIT','DEBIT')),
  amount_nova numeric(14,2) not null check (amount_nova > 0),
  balance_before_nova numeric(14,2) not null check (balance_before_nova >= 0),
  balance_after_nova numeric(14,2) not null check (balance_after_nova >= 0),
  reason text not null check (length(btrim(reason)) >= 3),
  executed_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists transaction_logs_member_date_idx
  on public.transaction_logs (member_id, created_at desc);

-- Salary edits are not balance transactions, so keep them in their own audit log.
create table if not exists public.member_salary_logs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  previous_salary_nova numeric(14,2) not null check (previous_salary_nova >= 0),
  new_salary_nova numeric(14,2) not null check (new_salary_nova >= 0),
  reason text not null check (length(btrim(reason)) >= 3),
  executed_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists member_salary_logs_member_date_idx
  on public.member_salary_logs (member_id, created_at desc);

-- ---------- Weekly salary payout batches ----------
create table if not exists public.salary_payouts (
  id uuid primary key default gen_random_uuid(),
  period_key text not null unique,
  total_amount_nova numeric(14,2) not null default 0 check (total_amount_nova >= 0),
  member_count integer not null default 0 check (member_count >= 0),
  executed_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.salary_payout_items (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references public.salary_payouts(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete restrict,
  amount_nova numeric(14,2) not null check (amount_nova > 0),
  balance_before_nova numeric(14,2) not null check (balance_before_nova >= 0),
  balance_after_nova numeric(14,2) not null check (balance_after_nova >= 0),
  created_at timestamptz not null default now(),
  unique (payout_id, member_id)
);

-- ---------- Supervisor history ----------
create table if not exists public.supervisor_logs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  member_name_snapshot text not null,
  action text not null check (action in ('APPOINTED','REMOVED')),
  executed_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists supervisor_logs_member_date_idx
  on public.supervisor_logs (member_id, created_at desc);

-- ---------- Game results / application settings ----------
create table if not exists public.game_results (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.members(id) on delete set null,
  game_key text not null check (game_key in ('domino','cards','chess')),
  result text not null check (result in ('WIN','LOSS','DRAW')),
  play_mode text not null default 'AI' check (play_mode in ('AI','LOCAL','ONLINE')),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  played_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists game_results_member_date_idx
  on public.game_results (member_id, played_at desc);

create table if not exists public.app_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (setting_key, setting_value, updated_by)
values
  ('currency', '"NOVA"'::jsonb, 'SYSTEM'),
  ('weekly_salary_schedule', '{"enabled":false,"weekday":null,"time":null,"timezone":"Asia/Baghdad"}'::jsonb, 'SYSTEM')
on conflict (setting_key) do nothing;

-- ---------- Active online game room directory ----------
create table if not exists public.game_rooms (
  code text primary key check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  game_key text not null check (game_key in ('domino','cards','chess')),
  host_peer_id text not null unique,
  host_name text not null default 'لاعب',
  player_name text,
  status text not null default 'waiting' check (status in ('waiting','playing')),
  spectator_count integer not null default 0 check (spectator_count >= 0 and spectator_count <= 100),
  manage_token_hash text not null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists game_rooms_lobby_idx
  on public.game_rooms (status, updated_at desc);

-- ---------- Updated-at trigger ----------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists admin_accounts_set_updated_at on public.admin_accounts;
create trigger admin_accounts_set_updated_at before update on public.admin_accounts
for each row execute function public.set_updated_at();

drop trigger if exists members_set_updated_at on public.members;
create trigger members_set_updated_at before update on public.members
for each row execute function public.set_updated_at();

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at before update on public.products
for each row execute function public.set_updated_at();

drop trigger if exists app_settings_set_updated_at on public.app_settings;
create trigger app_settings_set_updated_at before update on public.app_settings
for each row execute function public.set_updated_at();

-- ============================================================================
-- Trusted server-only RPC functions
-- All these functions must be called from Vercel API routes, not directly from
-- browser JavaScript. Each is revoked from PUBLIC/anon/authenticated below.
-- ============================================================================

-- Verify a member code. The caller's API should create a secure session cookie.
create or replace function public.authenticate_wano_member(
  p_name text,
  p_member_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_member public.members%rowtype;
  v_code text := upper(btrim(coalesce(p_member_code, '')));
begin
  if length(btrim(coalesce(p_name, ''))) = 0 or length(v_code) = 0 then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_member
  from public.members m
  where lower(btrim(m.name)) = lower(btrim(p_name))
    and crypt(v_code, m.member_code_hash) = m.member_code_hash
  limit 1;

  if not found then return jsonb_build_object('ok', false); end if;
  if v_member.status <> 'ACTIVE' then
    return jsonb_build_object('ok', false, 'reason', 'ACCOUNT_INACTIVE');
  end if;

  return jsonb_build_object(
    'ok', true,
    'member', jsonb_build_object(
      'id', v_member.id,
      'member_number', v_member.member_number,
      'name', v_member.name,
      'role', v_member.role,
      'status', v_member.status,
      'balance_nova', v_member.balance_nova,
      'weekly_salary_nova', v_member.weekly_salary_nova
    )
  );
end;
$$;

-- Verify manager credentials. The API must issue and validate the session token.
create or replace function public.authenticate_wano_admin(
  p_username text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.admin_accounts%rowtype;
begin
  select * into v_admin
  from public.admin_accounts a
  where a.username = lower(btrim(coalesce(p_username, '')))
    and crypt(coalesce(p_password, ''), a.password_hash) = a.password_hash
    and a.status = 'ACTIVE'
  limit 1;

  if not found then return jsonb_build_object('ok', false); end if;

  update public.admin_accounts set last_login_at = now() where id = v_admin.id;
  return jsonb_build_object(
    'ok', true,
    'admin', jsonb_build_object('id', v_admin.id, 'username', v_admin.username, 'display_name', v_admin.display_name)
  );
end;
$$;

-- Create a member while hashing the one-time code. The API may show the code
-- to the manager once; the database never stores its plain-text value.
create or replace function public.create_wano_member(
  p_name text,
  p_member_code text,
  p_weekly_salary_nova numeric,
  p_initial_balance_nova numeric,
  p_executed_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := upper(btrim(coalesce(p_member_code, '')));
  v_member public.members%rowtype;
begin
  if length(v_name) = 0 then raise exception 'INVALID_MEMBER_NAME'; end if;
  if length(v_code) < 4 or length(v_code) > 80 then raise exception 'INVALID_MEMBER_CODE'; end if;
  if coalesce(p_weekly_salary_nova, -1) < 0 or coalesce(p_initial_balance_nova, -1) < 0 then
    raise exception 'INVALID_MEMBER_AMOUNT';
  end if;

  if exists (
    select 1 from public.members m
    where crypt(v_code, m.member_code_hash) = m.member_code_hash
  ) then raise exception 'MEMBER_CODE_ALREADY_EXISTS'; end if;

  insert into public.members (name, member_code_hash, weekly_salary_nova, balance_nova)
  values (v_name, crypt(v_code, gen_salt('bf', 12)), p_weekly_salary_nova, p_initial_balance_nova)
  returning * into v_member;

  if p_initial_balance_nova > 0 then
    insert into public.transaction_logs (
      member_id, transaction_type, amount_nova, balance_before_nova,
      balance_after_nova, reason, executed_by
    ) values (
      v_member.id, 'CREDIT', p_initial_balance_nova, 0,
      p_initial_balance_nova, 'رصيد افتتاحي', coalesce(nullif(btrim(p_executed_by), ''), 'SYSTEM')
    );
  end if;

  return jsonb_build_object(
    'id', v_member.id,
    'member_number', v_member.member_number,
    'name', v_member.name,
    'role', v_member.role,
    'status', v_member.status,
    'balance_nova', v_member.balance_nova,
    'weekly_salary_nova', v_member.weekly_salary_nova
  );
end;
$$;

-- Atomic product purchase. A row lock prevents parallel purchases spending
-- the same balance twice. Product validity begins at the purchase timestamp.
create or replace function public.purchase_product(
  p_member_id uuid,
  p_product_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_product public.products%rowtype;
  v_purchase_id uuid;
  v_before numeric(14,2);
  v_after numeric(14,2);
  v_expires_at timestamptz;
  v_now timestamptz := now();
begin
  select * into v_member
  from public.members
  where id = p_member_id and status = 'ACTIVE'
  for update;
  if not found then raise exception 'MEMBER_NOT_ACTIVE'; end if;

  select * into v_product
  from public.products
  where id = p_product_id and is_active = true
  for update;
  if not found then raise exception 'PRODUCT_NOT_AVAILABLE'; end if;
  if v_now < v_product.offer_start or v_now > v_product.offer_end then
    raise exception 'OFFER_NOT_ACTIVE';
  end if;
  if v_member.balance_nova < v_product.price_nova then
    raise exception 'INSUFFICIENT_NOVA';
  end if;

  v_before := v_member.balance_nova;
  v_after := v_before - v_product.price_nova;
  v_expires_at := v_now + make_interval(days => v_product.validity_days);

  update public.members set balance_nova = v_after where id = v_member.id;
  insert into public.purchases (
    member_id, product_id, product_name, price_nova, purchased_at, expires_at
  ) values (
    v_member.id, v_product.id, v_product.name, v_product.price_nova, v_now, v_expires_at
  ) returning id into v_purchase_id;

  insert into public.transaction_logs (
    member_id, transaction_type, amount_nova, balance_before_nova,
    balance_after_nova, reason, executed_by, created_at
  ) values (
    v_member.id, 'DEBIT', v_product.price_nova, v_before, v_after,
    'شراء: ' || v_product.name, v_member.name, v_now
  );

  return jsonb_build_object(
    'purchase_id', v_purchase_id,
    'balance_nova', v_after,
    'purchased_at', v_now,
    'expires_at', v_expires_at
  );
end;
$$;

-- Manager adjustment of the member's Nova wallet.
create or replace function public.adjust_member_balance(
  p_member_id uuid,
  p_operation text,
  p_amount_nova numeric,
  p_reason text,
  p_executed_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_before numeric(14,2);
  v_after numeric(14,2);
  v_operation text := upper(btrim(coalesce(p_operation, '')));
begin
  if v_operation not in ('CREDIT','DEBIT') then raise exception 'INVALID_OPERATION'; end if;
  if coalesce(p_amount_nova, 0) <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'REASON_REQUIRED'; end if;

  select * into v_member from public.members where id = p_member_id for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;

  v_before := v_member.balance_nova;
  if v_operation = 'DEBIT' and v_before < p_amount_nova then raise exception 'INSUFFICIENT_NOVA'; end if;
  v_after := case when v_operation = 'CREDIT' then v_before + p_amount_nova else v_before - p_amount_nova end;

  update public.members set balance_nova = v_after where id = v_member.id;
  insert into public.transaction_logs (
    member_id, transaction_type, amount_nova, balance_before_nova,
    balance_after_nova, reason, executed_by
  ) values (
    v_member.id, v_operation, p_amount_nova, v_before, v_after,
    btrim(p_reason), coalesce(nullif(btrim(p_executed_by), ''), 'MANAGER')
  );

  return jsonb_build_object('member_id', v_member.id, 'balance_before_nova', v_before, 'balance_after_nova', v_after);
end;
$$;

-- Adjust a weekly salary without polluting the Nova wallet ledger.
create or replace function public.adjust_member_weekly_salary(
  p_member_id uuid,
  p_operation text,
  p_amount_nova numeric,
  p_reason text,
  p_executed_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_before numeric(14,2);
  v_after numeric(14,2);
  v_operation text := upper(btrim(coalesce(p_operation, '')));
begin
  if v_operation not in ('CREDIT','DEBIT') then raise exception 'INVALID_OPERATION'; end if;
  if coalesce(p_amount_nova, 0) <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'REASON_REQUIRED'; end if;

  select * into v_member from public.members where id = p_member_id for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;

  v_before := v_member.weekly_salary_nova;
  if v_operation = 'DEBIT' and v_before < p_amount_nova then raise exception 'SALARY_CANNOT_BE_NEGATIVE'; end if;
  v_after := case when v_operation = 'CREDIT' then v_before + p_amount_nova else v_before - p_amount_nova end;

  update public.members set weekly_salary_nova = v_after where id = v_member.id;
  insert into public.member_salary_logs (
    member_id, previous_salary_nova, new_salary_nova, reason, executed_by
  ) values (
    v_member.id, v_before, v_after, btrim(p_reason), coalesce(nullif(btrim(p_executed_by), ''), 'MANAGER')
  );

  return jsonb_build_object('member_id', v_member.id, 'previous_salary_nova', v_before, 'new_salary_nova', v_after);
end;
$$;

-- Appoint or remove a supervisor and keep an immutable history entry.
create or replace function public.set_member_supervisor(
  p_member_id uuid,
  p_is_supervisor boolean,
  p_executed_by_admin_id uuid,
  p_executed_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_action text;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;

  if coalesce(p_is_supervisor, false) then
    if v_member.role = 'SUPERVISOR' then raise exception 'ALREADY_SUPERVISOR'; end if;
    v_action := 'APPOINTED';
    update public.members
      set role = 'SUPERVISOR',
          supervisor_appointed_by = p_executed_by_admin_id,
          supervisor_appointed_at = now()
      where id = v_member.id;
  else
    if v_member.role <> 'SUPERVISOR' then raise exception 'NOT_A_SUPERVISOR'; end if;
    v_action := 'REMOVED';
    update public.members
      set role = 'MEMBER', supervisor_appointed_by = null, supervisor_appointed_at = null
      where id = v_member.id;
  end if;

  insert into public.supervisor_logs (member_id, member_name_snapshot, action, executed_by)
  values (v_member.id, v_member.name, v_action, coalesce(nullif(btrim(p_executed_by), ''), 'MANAGER'));

  return jsonb_build_object('member_id', v_member.id, 'action', v_action);
end;
$$;

-- Disable/enable accounts rather than deleting records that have financial history.
create or replace function public.set_member_status(
  p_member_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := upper(btrim(coalesce(p_status, '')));
  v_member public.members%rowtype;
begin
  if v_status not in ('ACTIVE','INACTIVE') then raise exception 'INVALID_MEMBER_STATUS'; end if;
  update public.members set status = v_status where id = p_member_id returning * into v_member;
  if not found then raise exception 'MEMBER_NOT_FOUND'; end if;
  return jsonb_build_object('member_id', v_member.id, 'status', v_member.status);
end;
$$;

-- Confirm a purchase announced in WhatsApp. Repeated confirmations are rejected.
create or replace function public.confirm_purchase_whatsapp(
  p_purchase_id uuid,
  p_confirmed_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase public.purchases%rowtype;
begin
  update public.purchases
    set whatsapp_confirmed = true,
        whatsapp_confirmed_by = coalesce(nullif(btrim(p_confirmed_by), ''), 'MANAGER'),
        whatsapp_confirmed_at = now()
  where id = p_purchase_id and whatsapp_confirmed = false
  returning * into v_purchase;

  if not found then raise exception 'PURCHASE_NOT_FOUND_OR_ALREADY_CONFIRMED'; end if;
  return jsonb_build_object('purchase_id', v_purchase.id, 'whatsapp_confirmed', true, 'confirmed_at', v_purchase.whatsapp_confirmed_at);
end;
$$;

-- One salary payout per period_key. The unique key and row locks make a batch
-- atomic and safe against duplicate clicks / concurrent requests.
create or replace function public.disburse_weekly_salaries(
  p_period_key text,
  p_executed_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout_id uuid;
  v_member public.members%rowtype;
  v_total numeric(14,2) := 0;
  v_count integer := 0;
  v_before numeric(14,2);
  v_after numeric(14,2);
  v_now timestamptz := now();
begin
  if length(btrim(coalesce(p_period_key, ''))) < 4 then raise exception 'INVALID_PERIOD_KEY'; end if;

  insert into public.salary_payouts (period_key, total_amount_nova, member_count, executed_by)
  values (btrim(p_period_key), 0, 0, coalesce(nullif(btrim(p_executed_by), ''), 'MANAGER'))
  on conflict (period_key) do nothing
  returning id into v_payout_id;

  if v_payout_id is null then raise exception 'SALARY_PERIOD_ALREADY_PAID'; end if;

  for v_member in
    select * from public.members
    where status = 'ACTIVE' and weekly_salary_nova > 0
    order by id
    for update
  loop
    v_before := v_member.balance_nova;
    v_after := v_before + v_member.weekly_salary_nova;

    update public.members set balance_nova = v_after where id = v_member.id;
    insert into public.salary_payout_items (
      payout_id, member_id, amount_nova, balance_before_nova, balance_after_nova, created_at
    ) values (
      v_payout_id, v_member.id, v_member.weekly_salary_nova, v_before, v_after, v_now
    );
    insert into public.transaction_logs (
      member_id, transaction_type, amount_nova, balance_before_nova,
      balance_after_nova, reason, executed_by, created_at
    ) values (
      v_member.id, 'CREDIT', v_member.weekly_salary_nova, v_before, v_after,
      'صرف الراتب الأسبوعي (' || btrim(p_period_key) || ')', coalesce(nullif(btrim(p_executed_by), ''), 'MANAGER'), v_now
    );

    v_total := v_total + v_member.weekly_salary_nova;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then raise exception 'NO_ELIGIBLE_MEMBERS'; end if;

  update public.salary_payouts
    set total_amount_nova = v_total, member_count = v_count
    where id = v_payout_id;

  return jsonb_build_object(
    'payout_id', v_payout_id,
    'period_key', btrim(p_period_key),
    'total_amount_nova', v_total,
    'member_count', v_count
  );
end;
$$;

-- ---------- Permissions: deny browser roles; only the trusted server key ----------
alter table public.admin_accounts enable row level security;
alter table public.members enable row level security;
alter table public.products enable row level security;
alter table public.purchases enable row level security;
alter table public.transaction_logs enable row level security;
alter table public.member_salary_logs enable row level security;
alter table public.salary_payouts enable row level security;
alter table public.salary_payout_items enable row level security;
alter table public.supervisor_logs enable row level security;
alter table public.game_results enable row level security;
alter table public.app_settings enable row level security;
alter table public.game_rooms enable row level security;

revoke all on public.admin_accounts, public.members, public.products, public.purchases,
  public.transaction_logs, public.member_salary_logs, public.salary_payouts,
  public.salary_payout_items, public.supervisor_logs, public.game_results,
  public.app_settings, public.game_rooms
from public, anon, authenticated;

grant all on public.admin_accounts, public.members, public.products, public.purchases,
  public.transaction_logs, public.member_salary_logs, public.salary_payouts,
  public.salary_payout_items, public.supervisor_logs, public.game_results,
  public.app_settings, public.game_rooms to service_role;
revoke all on sequence public.members_member_number_seq from public, anon, authenticated;
grant usage, select on sequence public.members_member_number_seq to service_role;

revoke all on function public.authenticate_wano_member(text, text) from public, anon, authenticated;
revoke all on function public.authenticate_wano_admin(text, text) from public, anon, authenticated;
revoke all on function public.create_wano_member(text, text, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.purchase_product(uuid, uuid) from public, anon, authenticated;
revoke all on function public.adjust_member_balance(uuid, text, numeric, text, text) from public, anon, authenticated;
revoke all on function public.adjust_member_weekly_salary(uuid, text, numeric, text, text) from public, anon, authenticated;
revoke all on function public.set_member_supervisor(uuid, boolean, uuid, text) from public, anon, authenticated;
revoke all on function public.set_member_status(uuid, text) from public, anon, authenticated;
revoke all on function public.confirm_purchase_whatsapp(uuid, text) from public, anon, authenticated;
revoke all on function public.disburse_weekly_salaries(text, text) from public, anon, authenticated;

grant execute on function public.authenticate_wano_member(text, text) to service_role;
grant execute on function public.authenticate_wano_admin(text, text) to service_role;
grant execute on function public.create_wano_member(text, text, numeric, numeric, text) to service_role;
grant execute on function public.purchase_product(uuid, uuid) to service_role;
grant execute on function public.adjust_member_balance(uuid, text, numeric, text, text) to service_role;
grant execute on function public.adjust_member_weekly_salary(uuid, text, numeric, text, text) to service_role;
grant execute on function public.set_member_supervisor(uuid, boolean, uuid, text) to service_role;
grant execute on function public.set_member_status(uuid, text) to service_role;
grant execute on function public.confirm_purchase_whatsapp(uuid, text) to service_role;
grant execute on function public.disburse_weekly_salaries(text, text) to service_role;

-- End of WANO⛩️STORE schema v2.

-- LLM Cost Optimizer — initial schema
-- Apply with: supabase db push (or paste into the Supabase SQL editor).
-- All private tables are accessed only through server-side service-role code.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  public_payload jsonb not null,
  pricing_version text not null,
  schema_version integer not null default 1,
  status text not null default 'ready' check (status in ('ready', 'archived')),
  constraint reports_public_payload_object check (jsonb_typeof(public_payload) = 'object')
);

comment on table public.reports is
  'Public-safe, allowlisted LLM cost reports. Never store email, company, role, lead ids, or raw plain-English descriptions here.';

create index if not exists reports_created_at_idx on public.reports (created_at desc);

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254 and position('@' in email) > 1),
  company_name text check (company_name is null or char_length(company_name) <= 120),
  role text check (role is null or char_length(role) <= 120),
  monthly_spend_band text check (
    monthly_spend_band is null or monthly_spend_band in (
      'under_500', '500_2000', '2000_10000', '10000_plus', 'prefer_not_to_say'
    )
  ),
  created_at timestamptz not null default now(),
  email_status text not null default 'pending'
    check (email_status in ('pending', 'sent', 'failed', 'not_configured')),
  email_provider_id text
);

comment on table public.leads is
  'Private lead records. RLS is enabled with no anon/authenticated policies; only the service role can read or write.';

create index if not exists leads_report_id_idx on public.leads (report_id);
create index if not exists leads_created_at_idx on public.leads (created_at desc);

create table if not exists public.llm_budget_daily (
  day_utc date primary key,
  reserved_micros bigint not null default 0 check (reserved_micros >= 0),
  spent_micros bigint not null default 0 check (spent_micros >= 0),
  updated_at timestamptz not null default now()
);

comment on table public.llm_budget_daily is
  'One row per UTC day. reserved_micros + spent_micros must never exceed the configured daily cap at reservation time.';

create table if not exists public.llm_budget_reservations (
  id uuid primary key default gen_random_uuid(),
  day_utc date not null references public.llm_budget_daily (day_utc) on delete cascade,
  reserved_micros bigint not null check (reserved_micros >= 0),
  actual_micros bigint,
  status text not null default 'reserved' check (status in ('reserved', 'settled')),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);

create index if not exists llm_budget_reservations_day_status_idx
  on public.llm_budget_reservations (day_utc, status);
create index if not exists llm_budget_reservations_created_at_idx
  on public.llm_budget_reservations (created_at desc);

create table if not exists public.rate_limit_windows (
  rate_key text primary key,
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  expires_at timestamptz not null
);

create index if not exists rate_limit_windows_expires_at_idx
  on public.rate_limit_windows (expires_at);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.reports enable row level security;
alter table public.leads enable row level security;
alter table public.llm_budget_daily enable row level security;
alter table public.llm_budget_reservations enable row level security;
alter table public.rate_limit_windows enable row level security;

-- Public report payloads contain no PII. Anonymous access is revoked, then
-- limited to ready rows and public columns only.
revoke all on public.reports from anon, authenticated;
grant select (id, public_payload, created_at, pricing_version, schema_version, status)
  on public.reports to anon;

drop policy if exists "Public can read ready reports" on public.reports;
create policy "Public can read ready reports"
  on public.reports
  for select
  to anon
  using (status = 'ready');

-- Private tables: no policies for anon/authenticated and revoke direct access.
revoke all on public.leads from anon, authenticated;
revoke all on public.llm_budget_daily from anon, authenticated;
revoke all on public.llm_budget_reservations from anon, authenticated;
revoke all on public.rate_limit_windows from anon, authenticated;

-- Service role (server-only key) is used by API routes and may bypass RLS.
grant all on public.reports to service_role;
grant all on public.leads to service_role;
grant all on public.llm_budget_daily to service_role;
grant all on public.llm_budget_reservations to service_role;
grant all on public.rate_limit_windows to service_role;

-- ---------------------------------------------------------------------------
-- Atomic per-IP fixed-window rate limiter
-- ---------------------------------------------------------------------------

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer,
  reset_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_start timestamptz;
  v_count integer;
  v_expires timestamptz;
begin
  if p_key is null or char_length(p_key) = 0 or position(':' in p_key) = 0 then
    raise exception 'invalid rate-limit key';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100000 then
    raise exception 'invalid rate limit';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid rate-limit window';
  end if;

  insert into public.rate_limit_windows as w (rate_key, window_start, count, expires_at)
  values (p_key, v_now, 0, v_now + make_interval(secs => p_window_seconds))
  on conflict (rate_key) do update
    set window_start = case when w.expires_at <= v_now then v_now else w.window_start end,
        count = case when w.expires_at <= v_now then 0 else w.count end,
        expires_at = case
          when w.expires_at <= v_now then v_now + make_interval(secs => p_window_seconds)
          else w.expires_at
        end;

  -- Lock the row so concurrent requests for the same key serialise.
  select w.window_start, w.count, w.expires_at
    into v_start, v_count, v_expires
    from public.rate_limit_windows w
   where w.rate_key = p_key
   for update;

  if v_count >= p_limit then
    return query
      select false,
             0,
             greatest(1, ceil(extract(epoch from (v_expires - v_now)))::integer),
             v_expires;
    return;
  end if;

  update public.rate_limit_windows w
     set count = w.count + 1
   where w.rate_key = p_key
   returning w.count, w.expires_at into v_count, v_expires;

  return query
    select true,
           greatest(0, p_limit - v_count),
           0,
           v_expires;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Atomic daily LLM budget reservation ($5/day cap by default, enforced fail-closed)
-- ---------------------------------------------------------------------------

create or replace function public.reserve_llm_budget(
  p_estimate_micros bigint,
  p_cap_micros bigint
)
returns table (
  allowed boolean,
  reservation_id uuid,
  day_utc date
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_day date := (now() at time zone 'utc')::date;
  v_reserved bigint;
  v_spent bigint;
  v_reservation_id uuid;
begin
  if p_estimate_micros is null or p_estimate_micros < 0 then
    return query select false, null::uuid, v_day;
    return;
  end if;
  if p_cap_micros is null or p_cap_micros < 0 then
    return query select false, null::uuid, v_day;
    return;
  end if;

  insert into public.llm_budget_daily (day_utc, reserved_micros, spent_micros)
  values (v_day, 0, 0)
  on conflict (day_utc) do nothing;

  -- Serialise all reservations for the UTC day. Concurrent callers wait here,
  -- so they cannot both spend the same remaining budget.
  select d.reserved_micros, d.spent_micros
    into v_reserved, v_spent
    from public.llm_budget_daily d
   where d.day_utc = v_day
   for update;

  if v_spent + v_reserved + p_estimate_micros > p_cap_micros then
    return query select false, null::uuid, v_day;
    return;
  end if;

  insert into public.llm_budget_reservations (day_utc, reserved_micros, status)
  values (v_day, p_estimate_micros, 'reserved')
  returning id into v_reservation_id;

  update public.llm_budget_daily d
     set reserved_micros = d.reserved_micros + p_estimate_micros,
         updated_at = now()
   where d.day_utc = v_day;

  return query select true, v_reservation_id, v_day;
end;
$$;

revoke all on function public.reserve_llm_budget(bigint, bigint) from public, anon, authenticated;
grant execute on function public.reserve_llm_budget(bigint, bigint) to service_role;

create or replace function public.settle_llm_budget(
  p_reservation_id uuid,
  p_actual_micros bigint
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date;
  v_reserved bigint;
  v_status text;
  v_actual bigint;
begin
  select r.day_utc, r.reserved_micros, r.status
    into v_day, v_reserved, v_status
    from public.llm_budget_reservations r
   where r.id = p_reservation_id
   for update;

  if not found or v_status <> 'reserved' then
    return false;
  end if;

  -- Worst-case reservation bounds recorded spend: even if a provider reports
  -- more tokens than expected, booked spend for one call cannot exceed the
  -- amount already reserved against the daily cap.
  v_actual := least(v_reserved, greatest(0, coalesce(p_actual_micros, 0)));

  update public.llm_budget_daily d
     set reserved_micros = greatest(0, d.reserved_micros - v_reserved),
         spent_micros = d.spent_micros + v_actual,
         updated_at = now()
   where d.day_utc = v_day;

  update public.llm_budget_reservations r
     set status = 'settled',
         actual_micros = v_actual,
         settled_at = now()
   where r.id = p_reservation_id;

  return true;
end;
$$;

revoke all on function public.settle_llm_budget(uuid, bigint) from public, anon, authenticated;
grant execute on function public.settle_llm_budget(uuid, bigint) to service_role;

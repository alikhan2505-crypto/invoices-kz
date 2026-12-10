-- Карточная оплата подписки через Freedom Pay (10.12.2026).
-- Отдельные таблицы, а не payment_requests: у payment_requests свои обходы (Kaspi-крон,
-- кошелёк, create-phone), и строка карточного платежа в них не должна попадать.
-- Пишет только сервис (service_role); клиент читает свои строки.

create table if not exists public.card_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  plan text not null check (plan in ('basic', 'pro')),
  billing_period text not null check (billing_period in ('monthly', 'annual')),
  -- Цена, на которую человек согласился галочкой. Дороже без нового согласия не списываем.
  consented_amount integer not null check (consented_amount > 0),
  recurring_profile_id text not null,
  profile_expires_at timestamptz,
  status text not null default 'active' check (status in ('active', 'cancelled', 'failed')),
  card_pan text,
  card_brand text,
  consent_at timestamptz not null,
  consent_text_version text not null default 'v1',
  fail_count integer not null default 0,
  last_error text,
  last_charge_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

-- Одна действующая подписка на человека.
create unique index if not exists card_subscriptions_one_active_idx
  on public.card_subscriptions (user_id) where status = 'active';
create index if not exists card_subscriptions_status_idx on public.card_subscriptions (status);

create table if not exists public.card_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  plan text not null check (plan in ('basic', 'pro')),
  billing_period text not null check (billing_period in ('monthly', 'annual')),
  amount integer not null check (amount > 0),
  kind text not null default 'first' check (kind in ('first', 'renewal')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired')),
  -- Человек поставил галочку автопродления именно на этом платеже.
  auto_renew boolean not null default false,
  consent_at timestamptz,
  subscription_id uuid references public.card_subscriptions (id) on delete set null,
  provider text not null default 'freedompay',
  provider_payment_id text,
  testing boolean not null default false,
  card_pan text,
  card_brand text,
  failure_code text,
  failure_description text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create unique index if not exists card_payments_provider_payment_idx
  on public.card_payments (provider, provider_payment_id) where provider_payment_id is not null;
create index if not exists card_payments_user_idx on public.card_payments (user_id, created_at desc);
create index if not exists card_payments_pending_idx on public.card_payments (status, created_at) where status = 'pending';

alter table public.card_subscriptions enable row level security;
alter table public.card_payments enable row level security;

drop policy if exists card_subscriptions_select_own on public.card_subscriptions;
create policy card_subscriptions_select_own on public.card_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists card_payments_select_own on public.card_payments;
create policy card_payments_select_own on public.card_payments
  for select to authenticated using (user_id = (select auth.uid()));

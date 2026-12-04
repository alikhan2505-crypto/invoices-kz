-- supabase/migrations/crm_02_refs.sql
-- CRM этап 1а, справочники: глобальный шаблон плана счетов (приказ МФ РК №185 от 23.05.2007),
-- счета и субконто организации, единицы, склады, контрагенты, номенклатура, crm_bootstrap().
-- Спецификация docs/superpowers/specs/2026-11-29-crm-invoices-kz-design.md, разделы 2.5, 3.1, 3.2;
-- контракт docs/superpowers/plans/2026-11-29-crm-stage-1a.md, раздел 2.3 «crm_02_refs.sql».
-- crm_bootstrap() только для profiles.is_admin: защита в глубину, пока продукт закрыт; при открытии
-- клиентам эта проверка снимается отдельной миграцией. kk-названия ждут вычитки основателя.
-- Применять после crm_01_core.sql.

-- =====================================================================================
-- Глобальный справочник: шаблон плана счетов (без org_id, пишет только владелец базы)
-- =====================================================================================

create table public.crm_ref_coa_template (
  plan_version text not null,
  code text not null check (code ~ '^[0-9]{4}$'),
  name_ru text not null,
  name_kk text not null,
  name_en text not null,
  kind text not null check (kind in ('A', 'P', 'AP')),
  is_quantitative boolean not null default false,
  is_technical boolean not null default false,
  subconto text[] not null default '{}' check (subconto <@ array['counterparty', 'item', 'warehouse']),
  sort int not null,
  valid_from date not null default '2008-01-01',
  valid_to date null,
  legal_ref text not null default 'Приказ МФ РК №185 от 23.05.2007',
  primary key (plan_version, code)
);

insert into public.crm_ref_coa_template
  (plan_version, code, name_ru, name_kk, name_en, kind, is_quantitative, is_technical, subconto, sort)
values
  ('mf185-2007', '0000', 'Ввод начальных остатков (вспомогательный)', 'Бастапқы қалдықтарды енгізу (көмекші)', 'Opening balances (technical)', 'AP', false, true, '{}', 10),
  ('mf185-2007', '1010', 'Денежные средства в кассе', 'Кассадағы ақша қаражаты', 'Cash on hand', 'A', false, false, '{}', 20),
  ('mf185-2007', '1030', 'Денежные средства на текущих банковских счетах', 'Ағымдағы банк шоттарындағы ақша қаражаты', 'Cash in current bank accounts', 'A', false, false, '{}', 30),
  ('mf185-2007', '1210', 'Краткосрочная дебиторская задолженность покупателей и заказчиков', 'Сатып алушылар мен тапсырыс берушілердің қысқа мерзімді дебиторлық берешегі', 'Short-term trade receivables', 'A', false, false, '{counterparty}', 40),
  ('mf185-2007', '1310', 'Сырьё и материалы', 'Шикізат және материалдар', 'Raw materials', 'A', true, false, '{item,warehouse}', 50),
  ('mf185-2007', '1320', 'Готовая продукция', 'Дайын өнім', 'Finished goods', 'A', true, false, '{item,warehouse}', 60),
  ('mf185-2007', '1330', 'Товары', 'Тауарлар', 'Goods for resale', 'A', true, false, '{item,warehouse}', 70),
  ('mf185-2007', '1340', 'Незавершённое производство', 'Аяқталмаған өндіріс', 'Work in progress', 'A', false, false, '{}', 80),
  ('mf185-2007', '1420', 'Налог на добавленную стоимость (к возмещению)', 'Қосылған құн салығы (өтелетін)', 'VAT recoverable', 'A', false, false, '{}', 90),
  ('mf185-2007', '1610', 'Краткосрочные авансы выданные', 'Берілген қысқа мерзімді аванстар', 'Short-term advances paid', 'A', false, false, '{counterparty}', 100),
  ('mf185-2007', '2410', 'Основные средства', 'Негізгі құралдар', 'Property, plant and equipment', 'A', false, false, '{}', 110),
  ('mf185-2007', '2420', 'Амортизация основных средств', 'Негізгі құралдардың амортизациясы', 'Accumulated depreciation', 'P', false, false, '{}', 120),
  ('mf185-2007', '3110', 'Корпоративный подоходный налог, подлежащий уплате', 'Төленуге тиісті корпоративтік табыс салығы', 'Corporate income tax payable', 'P', false, false, '{}', 130),
  ('mf185-2007', '3120', 'Индивидуальный подоходный налог', 'Жеке табыс салығы', 'Individual income tax', 'P', false, false, '{}', 140),
  ('mf185-2007', '3130', 'Налог на добавленную стоимость', 'Қосылған құн салығы', 'VAT payable', 'P', false, false, '{}', 150),
  ('mf185-2007', '3150', 'Социальный налог', 'Әлеуметтік салық', 'Social tax', 'P', false, false, '{}', 160),
  ('mf185-2007', '3210', 'Обязательства по социальному страхованию', 'Әлеуметтік сақтандыру бойынша міндеттемелер', 'Social insurance liabilities', 'P', false, false, '{}', 170),
  ('mf185-2007', '3220', 'Обязательства по пенсионным отчислениям', 'Зейнетақы аударымдары бойынша міндеттемелер', 'Pension contribution liabilities', 'P', false, false, '{}', 180),
  ('mf185-2007', '3310', 'Краткосрочная кредиторская задолженность поставщикам и подрядчикам', 'Жеткізушілер мен мердігерлерге қысқа мерзімді кредиторлық берешек', 'Short-term trade payables', 'P', false, false, '{counterparty}', 190),
  ('mf185-2007', '3350', 'Краткосрочная задолженность по оплате труда', 'Еңбекақы төлеу бойынша қысқа мерзімді берешек', 'Short-term payroll liabilities', 'P', false, false, '{}', 200),
  ('mf185-2007', '3510', 'Краткосрочные авансы полученные', 'Алынған қысқа мерзімді аванстар', 'Short-term advances received', 'P', false, false, '{counterparty}', 210),
  ('mf185-2007', '5010', 'Привилегированные акции', 'Артықшылықты акциялар', 'Preferred shares', 'P', false, false, '{}', 220),
  ('mf185-2007', '5030', 'Вклады и паи', 'Салымдар және жарналар', 'Contributions and shares', 'P', false, false, '{}', 230),
  ('mf185-2007', '5610', 'Нераспределённая прибыль (непокрытый убыток) отчётного года', 'Есепті жылдың бөлінбеген пайдасы (жабылмаған шығыны)', 'Retained earnings, current year', 'AP', false, false, '{}', 240),
  ('mf185-2007', '5620', 'Нераспределённая прибыль (непокрытый убыток) предыдущих лет', 'Алдыңғы жылдардың бөлінбеген пайдасы (жабылмаған шығыны)', 'Retained earnings, prior years', 'AP', false, false, '{}', 250),
  ('mf185-2007', '5710', 'Итоговая прибыль (итоговый убыток)', 'Қорытынды пайда (қорытынды залал)', 'Income summary', 'AP', false, false, '{}', 260),
  ('mf185-2007', '6010', 'Доход от реализации продукции и оказания услуг', 'Өнімді сатудан және қызметтер көрсетуден түсетін кіріс', 'Revenue from sales of goods and services', 'P', false, false, '{}', 270),
  ('mf185-2007', '7010', 'Себестоимость реализованной продукции и оказанных услуг', 'Сатылған өнім мен көрсетілген қызметтердің өзіндік құны', 'Cost of goods sold and services rendered', 'A', false, false, '{}', 280),
  ('mf185-2007', '7110', 'Расходы по реализации продукции и оказанию услуг', 'Өнімді сату және қызметтер көрсету бойынша шығыстар', 'Selling expenses', 'A', false, false, '{}', 290),
  ('mf185-2007', '7210', 'Административные расходы', 'Әкімшілік шығыстар', 'Administrative expenses', 'A', false, false, '{}', 300),
  ('mf185-2007', '8110', 'Основное производство', 'Негізгі өндіріс', 'Main production', 'A', false, false, '{}', 310),
  ('mf185-2007', '8410', 'Накладные расходы', 'Үстеме шығыстар', 'Overheads', 'A', false, false, '{}', 320);

-- =====================================================================================
-- Справочники организации
-- =====================================================================================

create table public.crm_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4}$'),
  name_ru text not null,
  name_kk text not null,
  name_en text not null,
  kind text not null check (kind in ('A', 'P', 'AP')),
  is_quantitative boolean not null,
  is_technical boolean not null,
  template_version text null,
  sort int not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code),
  unique (id, org_id)
);

create table public.crm_account_subconto (
  org_id uuid not null,
  account_id uuid not null,
  kind text not null check (kind in ('counterparty', 'item', 'warehouse')),
  sort smallint not null default 0,
  primary key (account_id, kind),
  foreign key (account_id, org_id) references public.crm_accounts(id, org_id) on delete cascade
);

create index crm_account_subconto_org_idx on public.crm_account_subconto (org_id);

create table public.crm_units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  code text not null,
  name_ru text not null,
  name_kk text not null,
  name_en text not null,
  okei text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code),
  unique (id, org_id)
);

create table public.crm_warehouses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  is_default boolean not null default false,
  marked_deleted boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);

create index crm_warehouses_org_idx on public.crm_warehouses (org_id);
create unique index crm_warehouses_one_default on public.crm_warehouses (org_id) where is_default;

-- kgd_risk / kgd_checked_at пишет клиент: подсказка, не юридический факт (план, раздел 8, п. 14).
-- source_client_id: ссылка на clients.id без FK, существующие таблицы не трогаем.
create table public.crm_counterparties (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  kind text not null default 'legal' check (kind in ('legal', 'ip', 'person', 'foreign')),
  name text not null check (length(trim(name)) > 0),
  bin_iin text null check (bin_iin ~ '^[0-9]{12}$'),
  country text not null default 'KZ' check (country ~ '^[A-Z]{2}$'),
  foreign_tax_id text null,
  is_resident boolean not null default true,
  vat_payer boolean null,
  kato text null,
  address text null,
  director text null,
  kgd_risk jsonb null,
  kgd_checked_at timestamptz null,
  source_client_id uuid null,
  marked_deleted boolean not null default false,
  search tsvector generated always as (
    to_tsvector('simple'::regconfig, coalesce(name, '') || ' ' || coalesce(bin_iin, ''))
  ) stored,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);

create index crm_counterparties_org_idx on public.crm_counterparties (org_id);
create unique index crm_counterparties_bin_per_org
  on public.crm_counterparties (org_id, bin_iin) where bin_iin is not null;
create index crm_counterparties_search_idx on public.crm_counterparties using gin (search);

create table public.crm_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  kind text not null default 'goods' check (kind in ('goods', 'material', 'product', 'service')),
  name text not null check (length(trim(name)) > 0),
  sku text null,
  unit_id uuid null,
  stock_account_code text not null default '1330' check (stock_account_code in ('1310', '1320', '1330')),
  vat_rate_code text not null default 'vat16' check (vat_rate_code in ('vat16', 'vat0', 'novat')),
  sale_price numeric(19,4) null check (sale_price >= 0),
  source_service_id uuid null,
  marked_deleted boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (unit_id, org_id) references public.crm_units(id, org_id)
);

create index crm_items_org_idx on public.crm_items (org_id);
create index crm_items_unit_idx on public.crm_items (unit_id, org_id);

-- =====================================================================================
-- Триггеры: неизменность id/org_id/created_* и updated_at
-- =====================================================================================

create trigger crm_a_guard_identity
  before insert or update on public.crm_warehouses
  for each row execute function public.crm_guard_row_identity();
create trigger crm_a_guard_identity
  before insert or update on public.crm_counterparties
  for each row execute function public.crm_guard_row_identity();
create trigger crm_a_guard_identity
  before insert or update on public.crm_items
  for each row execute function public.crm_guard_row_identity();

create trigger crm_z_set_updated_at
  before update on public.crm_accounts
  for each row execute function public.crm_set_updated_at();
create trigger crm_z_set_updated_at
  before update on public.crm_units
  for each row execute function public.crm_set_updated_at();
create trigger crm_z_set_updated_at
  before update on public.crm_warehouses
  for each row execute function public.crm_set_updated_at();
create trigger crm_z_set_updated_at
  before update on public.crm_counterparties
  for each row execute function public.crm_set_updated_at();
create trigger crm_z_set_updated_at
  before update on public.crm_items
  for each row execute function public.crm_set_updated_at();

-- =====================================================================================
-- Посев справочников организации и бутстрап
-- =====================================================================================

-- Внутренняя: зовут только crm_bootstrap() и тесты (суперпользователем). EXECUTE отозван у всех.
create function public.crm__seed_org_refs(p_org uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.crm_accounts
    (org_id, code, name_ru, name_kk, name_en, kind, is_quantitative, is_technical, template_version, sort)
  select p_org, t.code, t.name_ru, t.name_kk, t.name_en, t.kind, t.is_quantitative, t.is_technical,
         t.plan_version, t.sort
  from public.crm_ref_coa_template t
  where t.plan_version = 'mf185-2007' and t.valid_to is null;

  insert into public.crm_account_subconto (org_id, account_id, kind, sort)
  select p_org, a.id, s.kind, s.ord::smallint
  from public.crm_ref_coa_template t
  join public.crm_accounts a on a.org_id = p_org and a.code = t.code
  cross join lateral unnest(t.subconto) with ordinality as s(kind, ord)
  where t.plan_version = 'mf185-2007' and t.valid_to is null;

  insert into public.crm_warehouses (org_id, name, is_default) values (p_org, 'Основной склад', true);

  insert into public.crm_units (org_id, code, name_ru, name_kk, name_en, okei) values
    (p_org, 'pcs', 'шт', 'дана', 'pcs', '796'),
    (p_org, 'kg', 'кг', 'кг', 'kg', '166'),
    (p_org, 't', 'т', 'т', 't', '168'),
    (p_org, 'm3', 'м³', 'м³', 'm³', '113'),
    (p_org, 'l', 'л', 'л', 'l', '112'),
    (p_org, 'm', 'м', 'м', 'm', '006'),
    (p_org, 'm2', 'м²', 'м²', 'm²', '055'),
    (p_org, 'h', 'ч', 'сағ', 'h', '356');
end;
$$;

-- Организация из реквизитов профиля при первом входе. Вписать себя в чужую организацию нельзя:
-- членство создаётся только вместе с организацией, созданной этим же вызовом.
create function public.crm_bootstrap() returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_is_admin boolean;
  v_company text;
  v_bin text;
  v_vat text;
begin
  if v_uid is null then
    raise exception 'CRM_NOT_AUTHENTICATED: no authenticated user' using errcode = 'P0001';
  end if;

  select p.is_admin, p.company_name, p.bin_iin, p.vat_type
    into v_is_admin, v_company, v_bin, v_vat
  from public.profiles p
  where p.id = v_uid;

  if v_is_admin is distinct from true then
    raise exception 'CRM_ADMIN_ONLY: CRM is closed until the founder opens it' using errcode = 'P0001';
  end if;

  -- Уже есть: вернуть id и больше ничего не делать (отключённое членство не реактивируется).
  select o.id into v_org
  from public.crm_organizations o
  where o.legacy_owner_user_id = v_uid;
  if found then
    return v_org;
  end if;

  insert into public.crm_organizations (name, bin, kind, vat_payer, legacy_owner_user_id, created_by)
  values (
    coalesce(nullif(trim(v_company), ''), 'Моя организация'),
    case when v_bin ~ '^[0-9]{12}$' then v_bin end,
    -- вид только по настоящему БИН: из обрывка «12345» пятая цифра ничего не значит
    case when v_bin ~ '^[0-9]{4}[456][0-9]{7}$' then 'TOO' else 'IP' end,
    coalesce(v_vat, 'no_vat') <> 'no_vat',
    v_uid,
    v_uid
  )
  on conflict (legacy_owner_user_id) do nothing
  returning id into v_org;

  if v_org is null then
    -- Параллельный вызов того же пользователя успел первым.
    select o.id into v_org
    from public.crm_organizations o
    where o.legacy_owner_user_id = v_uid;
    return v_org;
  end if;

  insert into public.crm_org_members (org_id, user_id, roles, status)
  values (v_org, v_uid, array['owner'], 'active');

  perform public.crm__seed_org_refs(v_org);

  return v_org;
end;
$$;

-- =====================================================================================
-- RLS
-- =====================================================================================

alter table public.crm_ref_coa_template enable row level security;
alter table public.crm_accounts enable row level security;
alter table public.crm_account_subconto enable row level security;
alter table public.crm_units enable row level security;
alter table public.crm_warehouses enable row level security;
alter table public.crm_counterparties enable row level security;
alter table public.crm_items enable row level security;

create policy crm_ref_coa_template_select on public.crm_ref_coa_template
  for select to authenticated using (true);

create policy crm_accounts_select on public.crm_accounts
  for select to authenticated using (org_id in (select public.crm_my_org_ids()));

create policy crm_account_subconto_select on public.crm_account_subconto
  for select to authenticated using (org_id in (select public.crm_my_org_ids()));

create policy crm_units_select on public.crm_units
  for select to authenticated using (org_id in (select public.crm_my_org_ids()));

create policy crm_warehouses_select on public.crm_warehouses
  for select to authenticated using (org_id in (select public.crm_my_org_ids()));
create policy crm_warehouses_insert on public.crm_warehouses
  for insert to authenticated
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));
create policy crm_warehouses_update on public.crm_warehouses
  for update to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])))
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));

create policy crm_counterparties_select on public.crm_counterparties
  for select to authenticated using (org_id in (select public.crm_my_org_ids()));
create policy crm_counterparties_insert on public.crm_counterparties
  for insert to authenticated
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant', 'sales'])));
create policy crm_counterparties_update on public.crm_counterparties
  for update to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant', 'sales'])))
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant', 'sales'])));

create policy crm_items_select on public.crm_items
  for select to authenticated using (org_id in (select public.crm_my_org_ids()));
create policy crm_items_insert on public.crm_items
  for insert to authenticated
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));
create policy crm_items_update on public.crm_items
  for update to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])))
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));

-- =====================================================================================
-- Права на таблицы
-- =====================================================================================

revoke all on public.crm_ref_coa_template from anon;
revoke all on public.crm_accounts from anon;
revoke all on public.crm_account_subconto from anon;
revoke all on public.crm_units from anon;
revoke all on public.crm_warehouses from anon;
revoke all on public.crm_counterparties from anon;
revoke all on public.crm_items from anon;

revoke truncate, trigger, references, maintain on public.crm_ref_coa_template from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_accounts from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_account_subconto from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_units from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_warehouses from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_counterparties from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_items from anon, authenticated;

revoke insert, update, delete on public.crm_ref_coa_template from authenticated;
revoke insert, update, delete on public.crm_accounts from authenticated;
revoke insert, update, delete on public.crm_account_subconto from authenticated;
revoke insert, update, delete on public.crm_units from authenticated;
revoke delete on public.crm_warehouses from authenticated;
revoke delete on public.crm_counterparties from authenticated;
revoke delete on public.crm_items from authenticated;

-- =====================================================================================
-- Права на функции
-- =====================================================================================

revoke execute on function public.crm__seed_org_refs(uuid) from public, anon, authenticated, service_role;

revoke execute on function public.crm_bootstrap() from public, anon;
grant execute on function public.crm_bootstrap() to authenticated;

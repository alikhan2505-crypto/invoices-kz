-- supabase/migrations/crm_03_ledger.sql
-- CRM этап 1а, учёт: нумерация, документы и строки, регистр бухгалтерии (одна запись = Дт и Кт),
-- блокировка периода с журналом, черновики одной транзакцией, проведение и отмена проведения.
-- Спецификация docs/superpowers/specs/2026-11-29-crm-invoices-kz-design.md, разделы 3.3 - 3.5;
-- контракт docs/superpowers/plans/2026-11-29-crm-stage-1a.md, раздел 2.3 «crm_03_ledger.sql».
--
-- Главные правила:
--  * проводит и отменяет только service_role через crm_apply_posting / crm_unpost (маршрут API
--    проверяет пользователя, а сам RPC ещё раз проверяет роль p_actor_user_id);
--  * проверки роли сессии (current_user) живут только в функциях SECURITY INVOKER: внутри DEFINER
--    current_user = владелец функции, и такая проверка проходила бы всегда;
--  * период документа всегда считает триггер из doc_date по 'Asia/Almaty', клиенту не доверяем;
--  * движения нельзя менять (только удалить и вставить заново через RPC), а в закрытом периоде
--    нельзя ни вставить, ни удалить, даже суперпользователю.
-- Применять после crm_02_refs.sql.

-- =====================================================================================
-- Таблицы
-- =====================================================================================

create table public.crm_doc_sequences (
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  doc_type text not null,
  year int not null,
  prefix text not null,
  next_no int not null default 1,
  primary key (org_id, doc_type, year)
);

create table public.crm_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id),
  doc_type text not null check (doc_type in (
    'opening_balance', 'receipt', 'sale', 'transfer', 'writeoff', 'cash_in', 'cash_out', 'bank_in',
    'bank_out', 'payment_order', 'manual_op', 'payroll_posting', 'production_report',
    'cost_adjustment', 'hr_order'
  )),
  number text null,
  doc_date timestamptz not null default now(),
  period date not null,
  status text not null default 'draft' check (status in ('draft', 'posted', 'marked_deleted')),
  counterparty_id uuid null,
  warehouse_id uuid null,
  vat_mode text not null default 'excl' check (vat_mode in ('excl', 'none')),
  amount numeric(19,2) not null default 0,
  vat_amount numeric(19,2) not null default 0,
  comment text null,
  posted_at timestamptz null,
  posted_by uuid null,
  version int not null default 1,
  movements_hash text null,
  template_version text null,
  basis_document_id uuid null,
  basis_invoice_id uuid null,
  external_onec_ref text null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (counterparty_id, org_id) references public.crm_counterparties(id, org_id),
  foreign key (warehouse_id, org_id) references public.crm_warehouses(id, org_id),
  foreign key (basis_document_id, org_id) references public.crm_documents(id, org_id)
);

create index crm_documents_org_date_idx on public.crm_documents (org_id, doc_date desc);
create index crm_documents_org_status_idx on public.crm_documents (org_id, status);
create index crm_documents_org_period_idx on public.crm_documents (org_id, period);
create index crm_documents_counterparty_idx on public.crm_documents (counterparty_id, org_id);
create index crm_documents_warehouse_idx on public.crm_documents (warehouse_id, org_id);
create index crm_documents_basis_idx on public.crm_documents (basis_document_id, org_id);
create unique index crm_documents_number_per_year
  on public.crm_documents (org_id, doc_type, (extract(year from period)), number)
  where number is not null;

create table public.crm_document_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  document_id uuid not null,
  line_no int not null check (line_no > 0),
  tab text not null default 'goods' check (tab in ('goods', 'services', 'accounts')),
  item_id uuid null,
  unit_id uuid null,
  account_id uuid null,
  side text null check (side in ('dr', 'cr')),
  counterparty_id uuid null,
  qty numeric(15,3) null check (qty > 0),
  price numeric(19,4) null check (price >= 0),
  amount numeric(19,2) not null default 0 check (amount >= 0),
  vat_rate_code text not null default 'novat' check (vat_rate_code in ('vat16', 'vat0', 'novat')),
  vat_amount numeric(19,2) not null default 0 check (vat_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_id, line_no),
  unique (id, org_id),
  constraint crm_document_lines_item_or_account check (
    (item_id is not null and account_id is null and side is null)
    or (item_id is null and account_id is not null and side is not null)
  ),
  foreign key (document_id, org_id) references public.crm_documents(id, org_id) on delete cascade,
  foreign key (item_id, org_id) references public.crm_items(id, org_id),
  foreign key (unit_id, org_id) references public.crm_units(id, org_id),
  foreign key (account_id, org_id) references public.crm_accounts(id, org_id),
  foreign key (counterparty_id, org_id) references public.crm_counterparties(id, org_id)
);

create index crm_document_lines_org_idx on public.crm_document_lines (org_id);
create index crm_document_lines_item_idx on public.crm_document_lines (item_id, org_id);
create index crm_document_lines_unit_idx on public.crm_document_lines (unit_id, org_id);
create index crm_document_lines_account_idx on public.crm_document_lines (account_id, org_id);
create index crm_document_lines_counterparty_idx on public.crm_document_lines (counterparty_id, org_id);

create table public.crm_gl_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  recorder_id uuid not null,
  line_no int not null check (line_no > 0),
  period date not null,
  account_dr_id uuid not null,
  account_cr_id uuid not null,
  amount numeric(19,2) not null check (amount >= 0),
  qty numeric(15,3) null check (qty > 0),
  currency text not null default 'KZT',
  cur_amount numeric(19,2) null,
  content text null,
  template_rule_id text not null,
  source_line_no int null,
  dr_counterparty_id uuid null,
  dr_item_id uuid null,
  dr_warehouse_id uuid null,
  cr_counterparty_id uuid null,
  cr_item_id uuid null,
  cr_warehouse_id uuid null,
  created_at timestamptz not null default now(),
  unique (recorder_id, line_no),
  foreign key (recorder_id, org_id) references public.crm_documents(id, org_id),
  foreign key (account_dr_id, org_id) references public.crm_accounts(id, org_id),
  foreign key (account_cr_id, org_id) references public.crm_accounts(id, org_id),
  foreign key (dr_counterparty_id, org_id) references public.crm_counterparties(id, org_id),
  foreign key (cr_counterparty_id, org_id) references public.crm_counterparties(id, org_id),
  foreign key (dr_item_id, org_id) references public.crm_items(id, org_id),
  foreign key (cr_item_id, org_id) references public.crm_items(id, org_id),
  foreign key (dr_warehouse_id, org_id) references public.crm_warehouses(id, org_id),
  foreign key (cr_warehouse_id, org_id) references public.crm_warehouses(id, org_id)
);

create index crm_gl_entries_dr_idx on public.crm_gl_entries (org_id, account_dr_id, period);
create index crm_gl_entries_cr_idx on public.crm_gl_entries (org_id, account_cr_id, period);
create index crm_gl_entries_recorder_idx on public.crm_gl_entries (recorder_id);
create index crm_gl_entries_dr_item_idx on public.crm_gl_entries (dr_item_id) where dr_item_id is not null;
create index crm_gl_entries_cr_item_idx on public.crm_gl_entries (cr_item_id) where cr_item_id is not null;

create table public.crm_period_locks (
  org_id uuid primary key references public.crm_organizations(id) on delete cascade,
  lock_date date not null,
  set_by uuid null,
  reason text not null,
  set_at timestamptz not null default now()
);

-- Журнал блокировок: только добавление, пишет crm_set_period_lock. lock_date null = снятие.
create table public.crm_period_lock_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id),
  previous_lock_date date null,
  lock_date date null,
  reason text not null,
  set_by uuid null,
  set_at timestamptz not null default now()
);

create index crm_period_lock_log_org_idx on public.crm_period_lock_log (org_id, set_at desc);

-- =====================================================================================
-- Нумерация
-- =====================================================================================

-- Атомарно, без отдельного SELECT FOR UPDATE: два первых документа года не столкнутся на PK.
create function public.crm__claim_number_unchecked(p_org uuid, p_doc_type text, p_period date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year int := extract(year from p_period)::int;
  v_prefix text := case p_doc_type
    when 'opening_balance' then 'ВО'
    when 'receipt' then 'ПТ'
    when 'sale' then 'РТ'
    else 'ДОК'
  end;
  v_no int;
begin
  insert into public.crm_doc_sequences as s (org_id, doc_type, year, prefix, next_no)
  values (p_org, p_doc_type, v_year, v_prefix, 2)
  on conflict (org_id, doc_type, year) do update set next_no = s.next_no + 1
  returning s.next_no - 1 into v_no;

  -- lpad обрезает длинные строки, поэтому ширина не меньше длины номера
  return v_prefix || '-' || lpad(v_no::text, greatest(5, length(v_no::text)), '0');
end;
$$;

create function public.crm_claim_number(p_org uuid, p_doc_type text, p_period date default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'CRM_NOT_AUTHENTICATED: no authenticated user' using errcode = 'P0001';
  end if;
  if not (p_org in (select public.crm_org_ids_with_role(array['owner', 'accountant']))) then
    raise exception 'CRM_FORBIDDEN: only owner or accountant can claim a document number' using errcode = 'P0001';
  end if;
  if p_doc_type is null or p_doc_type not in (
    'opening_balance', 'receipt', 'sale', 'transfer', 'writeoff', 'cash_in', 'cash_out', 'bank_in',
    'bank_out', 'payment_order', 'manual_op', 'payroll_posting', 'production_report',
    'cost_adjustment', 'hr_order'
  ) then
    raise exception 'CRM_FORBIDDEN: unknown document type' using errcode = 'P0001';
  end if;
  return public.crm__claim_number_unchecked(
    p_org, p_doc_type, coalesce(p_period, (now() at time zone 'Asia/Almaty')::date)
  );
end;
$$;

-- =====================================================================================
-- Триггерные функции
-- =====================================================================================

-- Страж шапки документа. ОБЯЗАТЕЛЬНО SECURITY INVOKER: всё, что здесь, зависит от роли сессии.
-- Флаг проведения: GUC crm.posting = 'on' И служебная сессия. Обычный пользователь может выставить
-- GUC через set_config, но служебной сессией не станет.
create function public.crm_documents_a_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_service boolean := current_user in ('service_role', 'postgres');
  v_posting boolean := v_service and coalesce(current_setting('crm.posting', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_service then
      -- BEFORE-триггеры срабатывают раньше WITH CHECK политики. Без этой проверки посторонний со
      -- старой датой получил бы из crm_documents_b_derive ошибку с датой закрытия чужого периода.
      if not exists (
        select 1 from public.crm_org_ids_with_role(array['owner', 'accountant']) as o(id)
        where o.id = new.org_id
      ) then
        raise exception 'CRM_FORBIDDEN: no right to create documents in this organization'
          using errcode = '42501';
      end if;
      new.created_by := auth.uid();
      new.created_at := now();
      new.number := null;
    end if;
    if not v_posting then
      if new.status is distinct from 'draft'
         or new.posted_at is not null
         or new.posted_by is not null
         or new.movements_hash is not null
         or new.template_version is not null then
        raise exception 'CRM_STATUS_PROTECTED: a new document must be a draft' using errcode = 'P0001';
      end if;
      new.version := 1;
    end if;
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.doc_type is distinct from old.doc_type
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'CRM_FORBIDDEN: id, org_id, doc_type, created_by and created_at are immutable'
      using errcode = 'P0001';
  end if;
  if not v_service and new.number is distinct from old.number then
    raise exception 'CRM_FORBIDDEN: document number is immutable' using errcode = 'P0001';
  end if;

  if not v_posting then
    if old.status = 'posted' then
      raise exception 'CRM_DOC_IMMUTABLE: a posted document cannot be changed, unpost it first'
        using errcode = 'P0001';
    end if;

    if old.status = 'marked_deleted' then
      -- Разрешено только снять пометку, ничего больше не меняя.
      if new.status is distinct from 'draft'
         or (to_jsonb(new) - 'status' - 'version' - 'updated_at')
            is distinct from (to_jsonb(old) - 'status' - 'version' - 'updated_at') then
        raise exception 'CRM_DOC_IMMUTABLE: a document marked for deletion can only be restored'
          using errcode = 'P0001';
      end if;
    elsif new.status not in ('draft', 'marked_deleted')
       or new.posted_at is distinct from old.posted_at
       or new.posted_by is distinct from old.posted_by
       or new.movements_hash is distinct from old.movements_hash
       or new.template_version is distinct from old.template_version then
      raise exception 'CRM_STATUS_PROTECTED: posting fields change only through posting'
        using errcode = 'P0001';
    end if;

    new.version := old.version + 1;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Вычисляемые поля шапки. SECURITY DEFINER: читает блокировку и строки без RLS, поэтому блокировка
-- не «исчезает» для роли, которая пишет, но не читает crm_period_locks. От роли здесь ничего не зависит.
create function public.crm_documents_b_derive() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lock date;
begin
  new.period := (new.doc_date at time zone 'Asia/Almaty')::date;

  select l.lock_date into v_lock
  from public.crm_period_locks l
  where l.org_id = new.org_id;

  if v_lock is not null then
    if tg_op = 'INSERT' then
      if new.period <= v_lock then
        raise exception 'CRM_PERIOD_LOCKED: period is closed through %', v_lock using errcode = 'P0001';
      end if;
    elsif old.period is distinct from new.period
          and (old.period <= v_lock or new.period <= v_lock) then
      raise exception 'CRM_PERIOD_LOCKED: period is closed through %', v_lock using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if new.number is null then
      new.number := public.crm__claim_number_unchecked(new.org_id, new.doc_type, new.period);
    end if;
  elsif extract(year from old.period) is distinct from extract(year from new.period) then
    new.number := public.crm__claim_number_unchecked(new.org_id, new.doc_type, new.period);
  end if;

  -- Шапка всегда равна строкам.
  select coalesce(sum(l.amount), 0), coalesce(sum(l.vat_amount), 0)
    into new.amount, new.vat_amount
  from public.crm_document_lines l
  where l.document_id = new.id;

  return new;
end;
$$;

-- Строки меняются только у черновика. Родитель читается под RLS вызывающего: невидимый родитель
-- даёт NULL, то есть отказ, а не пропуск.
create function public.crm_b_lines_parent() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_doc uuid;
  v_status text;
begin
  if tg_op = 'INSERT' then
    v_doc := new.document_id;
  else
    v_doc := old.document_id;
  end if;

  select d.status into v_status from public.crm_documents d where d.id = v_doc;

  if v_status is distinct from 'draft' then
    raise exception 'CRM_DOC_IMMUTABLE: lines can be changed only in a draft' using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Любая правка строк поднимает version документа и пересчитывает суммы шапки.
create function public.crm_lines_touch_document() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_doc uuid;
begin
  if tg_op = 'DELETE' then
    v_doc := old.document_id;
  else
    v_doc := new.document_id;
  end if;
  update public.crm_documents d set updated_at = now() where d.id = v_doc;
  return null;
end;
$$;

-- Регистр: закрытый период и неизменность, без исключений для ролей и без флага.
create function public.crm_gl_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_lock date;
begin
  if tg_op = 'INSERT' then
    v_org := new.org_id;
  else
    v_org := old.org_id;
  end if;

  select l.lock_date into v_lock from public.crm_period_locks l where l.org_id = v_org;

  if v_lock is not null then
    if tg_op <> 'INSERT' and old.period <= v_lock then
      raise exception 'CRM_PERIOD_LOCKED: period is closed through %', v_lock using errcode = 'P0001';
    end if;
    if tg_op <> 'DELETE' and new.period <= v_lock then
      raise exception 'CRM_PERIOD_LOCKED: period is closed through %', v_lock using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    raise exception 'CRM_GL_IMMUTABLE: ledger entries cannot be updated' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create function public.crm_gl_forbid_truncate() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'CRM_GL_IMMUTABLE: ledger entries cannot be truncated' using errcode = 'P0001';
end;
$$;

create function public.crm_forbid_truncate() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'CRM_FORBIDDEN: table % cannot be truncated', tg_table_name using errcode = 'P0001';
end;
$$;

create function public.crm_lock_log_append_only() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'CRM_FORBIDDEN: the period lock log is append-only' using errcode = 'P0001';
end;
$$;

-- =====================================================================================
-- Триггеры (BEFORE-триггеры одной таблицы срабатывают по алфавиту имён)
-- =====================================================================================

create trigger crm_documents_a_guard
  before insert or update on public.crm_documents
  for each row execute function public.crm_documents_a_guard();
create trigger crm_documents_b_derive
  before insert or update on public.crm_documents
  for each row execute function public.crm_documents_b_derive();
create trigger crm_documents_truncate
  before truncate on public.crm_documents
  for each statement execute function public.crm_forbid_truncate();

create trigger crm_a_guard_identity
  before insert or update on public.crm_document_lines
  for each row execute function public.crm_guard_row_identity();
create trigger crm_b_lines_parent
  before insert or update or delete on public.crm_document_lines
  for each row execute function public.crm_b_lines_parent();
create trigger crm_z_set_updated_at
  before update on public.crm_document_lines
  for each row execute function public.crm_set_updated_at();
create trigger crm_lines_touch_document
  after insert or update or delete on public.crm_document_lines
  for each row execute function public.crm_lines_touch_document();
create trigger crm_document_lines_truncate
  before truncate on public.crm_document_lines
  for each statement execute function public.crm_forbid_truncate();

create trigger crm_gl_guard
  before insert or update or delete on public.crm_gl_entries
  for each row execute function public.crm_gl_guard();
create trigger crm_gl_entries_truncate
  before truncate on public.crm_gl_entries
  for each statement execute function public.crm_gl_forbid_truncate();

create trigger crm_period_locks_truncate
  before truncate on public.crm_period_locks
  for each statement execute function public.crm_forbid_truncate();

create trigger crm_period_lock_log_append_only
  before update or delete on public.crm_period_lock_log
  for each row execute function public.crm_lock_log_append_only();
create trigger crm_period_lock_log_truncate
  before truncate on public.crm_period_lock_log
  for each statement execute function public.crm_forbid_truncate();

-- =====================================================================================
-- Блокировка периода
-- =====================================================================================

create function public.crm_set_period_lock(p_org uuid, p_lock_date date, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_previous date;
begin
  if v_uid is null then
    raise exception 'CRM_NOT_AUTHENTICATED: no authenticated user' using errcode = 'P0001';
  end if;
  if not (p_org in (select public.crm_org_ids_with_role(array['owner']))) then
    raise exception 'CRM_FORBIDDEN: only an owner can change the period lock' using errcode = 'P0001';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'CRM_LOCK_REASON_REQUIRED: a reason of at least 3 characters is required'
      using errcode = 'P0001';
  end if;

  -- Та же блокировка, что в crm_apply_posting: закрытие периода не проскочит мимо идущего проведения.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 0));

  select l.lock_date into v_previous from public.crm_period_locks l where l.org_id = p_org;

  if p_lock_date is null then
    delete from public.crm_period_locks l where l.org_id = p_org;
  else
    insert into public.crm_period_locks (org_id, lock_date, set_by, reason, set_at)
    values (p_org, p_lock_date, v_uid, trim(p_reason), now())
    on conflict (org_id) do update
      set lock_date = excluded.lock_date,
          set_by = excluded.set_by,
          reason = excluded.reason,
          set_at = excluded.set_at;
  end if;

  insert into public.crm_period_lock_log (org_id, previous_lock_date, lock_date, reason, set_by)
  values (p_org, v_previous, p_lock_date, trim(p_reason), v_uid);
end;
$$;

-- =====================================================================================
-- Черновик: шапка и строки одной транзакцией с проверкой версии
-- =====================================================================================

-- Уже созданный документ с этим id в этой организации; null, если его нет (или его не видно).
-- pristine: свой черновик, который после создания никто не менял. Шапка и строки создаются одной
-- транзакцией с одним now(), а любая более поздняя правка (и строк тоже) сдвигает updated_at.
create function public.crm__existing_draft(p_doc_id uuid, p_org uuid) returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'result', 'exists',
    'id', d.id,
    'version', d.version,
    'pristine', d.status = 'draft' and d.created_by is not distinct from auth.uid()
      and d.updated_at = d.created_at
  )
  from public.crm_documents d
  where d.id = p_doc_id and d.org_id = p_org
$$;

-- p_expected_version = null создаёт документ, иначе сохраняет документ p_doc_id этой версии.
-- При создании p_doc_id придумывает форма: если ответ на первую запись потерялся, повтор находит
-- созданный документ (result = 'exists') и не создаёт второй.
create function public.crm_save_draft(
  p_doc_id uuid,
  p_expected_version int,
  p_header jsonb,
  p_lines jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_org uuid;
  v_status text;
  v_version int;
  v_line record;
  v_current_line int;
  v_existing jsonb;
begin
  if p_expected_version is null then
    v_org := (p_header ->> 'org_id')::uuid;
    v_existing := public.crm__existing_draft(p_doc_id, v_org);
    if v_existing is not null then
      return v_existing;
    end if;
    begin
      insert into public.crm_documents
        (id, org_id, doc_type, doc_date, counterparty_id, warehouse_id, vat_mode, comment)
      values (
        coalesce(p_doc_id, gen_random_uuid()),
        v_org,
        p_header ->> 'doc_type',
        coalesce((p_header ->> 'doc_date')::timestamptz, now()),
        (p_header ->> 'counterparty_id')::uuid,
        (p_header ->> 'warehouse_id')::uuid,
        coalesce(p_header ->> 'vat_mode', 'excl'),
        p_header ->> 'comment'
      )
      returning id, org_id into v_id, v_org;
    exception
      when unique_violation then
        -- Два одинаковых запроса пришли одновременно: второй отвечает как повтор. Блок откатывает
        -- и выданный номер, поэтому в нумерации не остаётся дыры.
        v_existing := public.crm__existing_draft(p_doc_id, v_org);
        if v_existing is null then
          raise;
        end if;
        return v_existing;
    end;
  else
    select d.id, d.org_id, d.status, d.version
      into v_id, v_org, v_status, v_version
    from public.crm_documents d
    where d.id = p_doc_id
    for update;

    if not found then
      raise exception 'CRM_DOC_NOT_FOUND: document not found' using errcode = 'P0001';
    end if;
    if v_version is distinct from p_expected_version then
      return jsonb_build_object('result', 'stale', 'id', v_id, 'version', v_version);
    end if;
    if v_status <> 'draft' then
      raise exception 'CRM_DOC_IMMUTABLE: only a draft can be edited' using errcode = 'P0001';
    end if;

    update public.crm_documents d set
      doc_date = case when p_header ? 'doc_date'
        then coalesce((p_header ->> 'doc_date')::timestamptz, d.doc_date) else d.doc_date end,
      counterparty_id = case when p_header ? 'counterparty_id'
        then (p_header ->> 'counterparty_id')::uuid else d.counterparty_id end,
      warehouse_id = case when p_header ? 'warehouse_id'
        then (p_header ->> 'warehouse_id')::uuid else d.warehouse_id end,
      vat_mode = case when p_header ? 'vat_mode'
        then coalesce(p_header ->> 'vat_mode', d.vat_mode) else d.vat_mode end,
      comment = case when p_header ? 'comment' then p_header ->> 'comment' else d.comment end
    where d.id = v_id;

    delete from public.crm_document_lines l where l.document_id = v_id;
  end if;

  begin
    for v_line in
      select *
      from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as l(
        line_no int, tab text, item_id uuid, unit_id uuid, account_id uuid, side text,
        counterparty_id uuid, qty numeric, price numeric, amount numeric,
        vat_rate_code text, vat_amount numeric
      )
    loop
      v_current_line := v_line.line_no;
      insert into public.crm_document_lines (
        org_id, document_id, line_no, tab, item_id, unit_id, account_id, side, counterparty_id,
        qty, price, amount, vat_rate_code, vat_amount
      ) values (
        v_org, v_id, v_line.line_no, coalesce(v_line.tab, 'goods'), v_line.item_id, v_line.unit_id,
        v_line.account_id, v_line.side, v_line.counterparty_id, v_line.qty, v_line.price,
        coalesce(v_line.amount, 0), coalesce(v_line.vat_rate_code, 'novat'),
        coalesce(v_line.vat_amount, 0)
      );
    end loop;
  exception
    when invalid_text_representation or invalid_parameter_value or numeric_value_out_of_range
      or not_null_violation or foreign_key_violation or unique_violation or check_violation then
      raise exception 'CRM_BAD_LINE: line %: %', coalesce(v_current_line::text, '?'), sqlerrm
        using errcode = 'P0001';
  end;

  select d.version into v_version from public.crm_documents d where d.id = v_id;
  return jsonb_build_object('result', 'saved', 'id', v_id, 'version', v_version);
end;
$$;

-- =====================================================================================
-- Остатки
-- =====================================================================================

-- Отчёты отказывают тому, кто не видит книгу. Иначе RLS молча отдал бы пустоту, и «Книги сходятся»
-- появилось бы у человека, который потерял доступ. Служебная сессия проходит без членства.
create function public.crm__require_ledger_read(p_org uuid) returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if current_user in ('service_role', 'postgres') then
    return;
  end if;
  if not exists (
    select 1 from public.crm_org_ids_with_role(array['owner', 'admin', 'accountant']) as o(id)
    where o.id = p_org
  ) then
    raise exception 'CRM_FORBIDDEN: no access to the ledger of this organization' using errcode = 'P0001';
  end if;
end;
$$;

-- SECURITY INVOKER: под authenticated работает RLS (видят только owner, admin, accountant).
create function public.crm_stock_balances(
  p_org uuid,
  p_item_ids uuid[] default null,
  p_exclude_recorder uuid default null
) returns table (account_code text, item_id uuid, warehouse_id uuid, qty text, amount text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.crm__require_ledger_read(p_org);
  return query
  with m as (
    select a.code as code, e.dr_item_id as item, e.dr_warehouse_id as wh, e.qty as q, e.amount as s
    from public.crm_gl_entries e
    join public.crm_accounts a on a.id = e.account_dr_id and a.org_id = e.org_id
    where e.org_id = p_org
      and a.is_quantitative
      and (p_item_ids is null or e.dr_item_id = any (p_item_ids))
      and (p_exclude_recorder is null or e.recorder_id <> p_exclude_recorder)
    union all
    select a.code, e.cr_item_id, e.cr_warehouse_id, -e.qty, -e.amount
    from public.crm_gl_entries e
    join public.crm_accounts a on a.id = e.account_cr_id and a.org_id = e.org_id
    where e.org_id = p_org
      and a.is_quantitative
      and (p_item_ids is null or e.cr_item_id = any (p_item_ids))
      and (p_exclude_recorder is null or e.recorder_id <> p_exclude_recorder)
  )
  select m.code, m.item, m.wh,
         round(coalesce(sum(m.q), 0), 3)::text,
         round(coalesce(sum(m.s), 0), 2)::text
  from m
  group by m.code, m.item, m.wh
  order by m.code, m.item, m.wh;
end;
$$;

-- Внутренняя проверка остатков после проведения и отмены. Кроме условий контракта (количество < 0
-- или ноль при ненулевой сумме) отклоняет и отрицательную сумму: иначе перепроведённое дешевле
-- поступление дало бы остаток с минусом, а следующая продажа отрицательную себестоимость.
create function public.crm__assert_stock(p_org uuid, p_item_ids uuid[]) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_bad record;
begin
  if p_item_ids is null or cardinality(p_item_ids) = 0 then
    return;
  end if;
  select b.account_code, b.item_id, b.qty, b.amount into v_bad
  from public.crm_stock_balances(p_org, p_item_ids, null) b
  where b.qty::numeric < 0
     or b.amount::numeric < 0
     or (b.qty::numeric = 0 and b.amount::numeric <> 0)
  limit 1;
  if found then
    raise exception 'CRM_NEGATIVE_STOCK: account %, item %, qty %, amount %',
      v_bad.account_code, v_bad.item_id, v_bad.qty, v_bad.amount using errcode = 'P0001';
  end if;
end;
$$;

-- =====================================================================================
-- Проведение и отмена проведения (только service_role)
-- =====================================================================================

create function public.crm__posting_result(p_result text, p_doc_id uuid) returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'result', p_result,
    'version', d.version,
    'status', d.status,
    'movements_hash', d.movements_hash
  )
  from public.crm_documents d
  where d.id = p_doc_id
$$;

-- p_stock: остатки, по которым сервер посчитал себестоимость (строки crm_stock_balances по позициям
-- движений, без собственных движений документа). Он читает их ДО блокировки, поэтому здесь, уже под
-- ней, они сверяются с текущими. Изменились: ответ 'stale_stock', сервер пересчитывает и повторяет.
create function public.crm_apply_posting(
  p_doc_id uuid,
  p_expected_version int,
  p_movements jsonb,
  p_movements_hash text,
  p_actor_user_id uuid,
  p_template_version text,
  p_stock jsonb default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_doc public.crm_documents%rowtype;
  v_lock date;
  v_items uuid[] := '{}';
  v_seen int[] := '{}';
  v_current_line int;
  v_dr_id uuid;
  v_dr_quant boolean;
  v_cr_id uuid;
  v_cr_quant boolean;
  -- JSON null и SQL NULL значат одно: остатки не переданы. Что придёт, зависит от шлюза.
  v_stock jsonb := nullif(p_stock, 'null'::jsonb);
  v_stock_changed boolean;
  m record;
  s record;
begin
  -- 0. Все проводки и отмены одной организации идут строго по очереди.
  select d.org_id into v_org from public.crm_documents d where d.id = p_doc_id;
  if not found then
    raise exception 'CRM_DOC_NOT_FOUND: document not found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text, 0));

  -- 1. Флаг проведения (работает только у служебной сессии, см. crm_documents_a_guard).
  perform set_config('crm.posting', 'on', true);
  perform set_config('crm.actor_kind', 'human', true);

  -- 2. Документ под блокировкой строки.
  select * into v_doc from public.crm_documents d where d.id = p_doc_id for update;
  if not found then
    raise exception 'CRM_DOC_NOT_FOUND: document not found' using errcode = 'P0001';
  end if;

  -- 3. Кто проводит: активный owner или accountant организации документа.
  if not exists (
    select 1 from public.crm_org_members mem
    where mem.org_id = v_doc.org_id
      and mem.user_id = p_actor_user_id
      and mem.status = 'active'
      and mem.roles && array['owner', 'accountant']
  ) then
    raise exception 'CRM_FORBIDDEN: actor must be an active owner or accountant' using errcode = 'P0001';
  end if;

  -- 4. Повтор с тем же хешем (двойной клик) ничего не меняет.
  if v_doc.status = 'posted' and v_doc.movements_hash = p_movements_hash then
    perform set_config('crm.posting', 'off', true);
    return public.crm__posting_result('unchanged', p_doc_id);
  end if;

  -- 5. Устаревшая версия.
  if v_doc.version is distinct from p_expected_version then
    perform set_config('crm.posting', 'off', true);
    return public.crm__posting_result('stale', p_doc_id);
  end if;

  -- 6. Пометка удаления.
  if v_doc.status = 'marked_deleted' then
    raise exception 'CRM_DOC_DELETED: document is marked for deletion' using errcode = 'P0001';
  end if;

  -- 7. Закрытый период.
  select l.lock_date into v_lock from public.crm_period_locks l where l.org_id = v_doc.org_id;
  if v_lock is not null and v_doc.period <= v_lock then
    raise exception 'CRM_PERIOD_LOCKED: period is closed through %', v_lock using errcode = 'P0001';
  end if;

  -- 8. Форма входа.
  if p_movements_hash is null or p_movements_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'CRM_BAD_HASH: movements hash must be 64 lowercase hex characters'
      using errcode = 'P0001';
  end if;
  if p_movements is null
     or jsonb_typeof(p_movements) <> 'array'
     or jsonb_array_length(p_movements) = 0 then
    raise exception 'CRM_EMPTY_MOVEMENTS: at least one movement is required' using errcode = 'P0001';
  end if;

  -- 8a. Остатки, по которым посчитана себестоимость, всё ещё те же.
  if v_doc.doc_type = 'sale' and v_stock is null then
    raise exception 'CRM_BAD_MOVEMENT: a sale needs the stock balances its cost was computed from'
      using errcode = 'P0001';
  end if;
  if v_stock is not null then
    begin
      with moved as (
        select coalesce(array_agg(distinct x.item), '{}') as ids
        from jsonb_to_recordset(p_movements) as r(dr_item_id uuid, cr_item_id uuid)
        cross join lateral (values (r.dr_item_id), (r.cr_item_id)) as x(item)
        where x.item is not null
      ),
      actual as (
        select b.account_code, b.item_id, b.warehouse_id, b.qty::numeric as qty, b.amount::numeric as amount
        from moved
        cross join lateral public.crm_stock_balances(v_doc.org_id, moved.ids, p_doc_id) b
      ),
      used as (
        select r.account_code, r.item_id, r.warehouse_id, r.qty, r.amount
        from jsonb_to_recordset(v_stock) as r(
          account_code text, item_id uuid, warehouse_id uuid, qty numeric, amount numeric)
      ),
      -- Нулевая строка и её отсутствие это один и тот же остаток.
      a as (select * from actual where actual.qty <> 0 or actual.amount <> 0),
      u as (select * from used where used.qty <> 0 or used.amount <> 0)
      select exists (select * from a except select * from u)
          or exists (select * from u except select * from a)
        into v_stock_changed;
    exception
      when invalid_text_representation or invalid_parameter_value or numeric_value_out_of_range then
        raise exception 'CRM_BAD_MOVEMENT: stock balances are malformed: %', sqlerrm using errcode = 'P0001';
    end;
    if v_stock_changed then
      perform set_config('crm.posting', 'off', true);
      return public.crm__posting_result('stale_stock', p_doc_id);
    end if;
  end if;

  -- 9. Старые движения: запомнить позиции и удалить (период проверит crm_gl_guard).
  select coalesce(array_agg(distinct x.item), '{}') into v_items
  from public.crm_gl_entries e
  cross join lateral (values (e.dr_item_id), (e.cr_item_id)) as x(item)
  where e.recorder_id = p_doc_id and x.item is not null;

  delete from public.crm_gl_entries e where e.recorder_id = p_doc_id;

  -- 10-11. Разбор, явные проверки и вставка. Ошибки разбора и ограничений становятся CRM_BAD_MOVEMENT.
  begin
    for m in
      select *
      from jsonb_to_recordset(p_movements) as r(
        line_no int, rule_id text, source_line_no int, dr text, cr text, amount numeric, qty numeric,
        dr_counterparty_id uuid, dr_item_id uuid, dr_warehouse_id uuid,
        cr_counterparty_id uuid, cr_item_id uuid, cr_warehouse_id uuid, content text
      )
    loop
      v_current_line := m.line_no;

      if m.line_no is null or m.rule_id is null or trim(m.rule_id) = ''
         or m.dr is null or m.cr is null or m.amount is null then
        raise exception 'CRM_BAD_MOVEMENT: line %: line_no, rule_id, dr, cr and amount are required',
          coalesce(m.line_no::text, '?') using errcode = 'P0001';
      end if;
      if m.line_no <= 0 or m.line_no = any (v_seen) then
        raise exception 'CRM_BAD_MOVEMENT: line %: line_no must be positive and unique', m.line_no
          using errcode = 'P0001';
      end if;
      v_seen := v_seen || m.line_no;

      -- NaN и Infinity в Postgres больше любого числа, поэтому верхняя граница ловит и их.
      if m.amount < 0 or m.amount > 99999999999999999.99 or m.amount <> round(m.amount, 2) then
        raise exception 'CRM_BAD_MOVEMENT: line %: amount is negative, too large or too precise', m.line_no
          using errcode = 'P0001';
      end if;
      if m.qty is not null then
        if m.qty <= 0 then
          raise exception 'CRM_QTY: line %: quantity must be positive', m.line_no using errcode = 'P0001';
        end if;
        if m.qty > 999999999999.999 or m.qty <> round(m.qty, 3) then
          raise exception 'CRM_BAD_MOVEMENT: line %: quantity is too large or too precise', m.line_no
            using errcode = 'P0001';
        end if;
      end if;

      select a.id, a.is_quantitative into v_dr_id, v_dr_quant
      from public.crm_accounts a where a.org_id = v_doc.org_id and a.code = m.dr;
      if not found then
        raise exception 'CRM_BAD_MOVEMENT: line %: unknown debit account %', m.line_no, m.dr
          using errcode = 'P0001';
      end if;
      select a.id, a.is_quantitative into v_cr_id, v_cr_quant
      from public.crm_accounts a where a.org_id = v_doc.org_id and a.code = m.cr;
      if not found then
        raise exception 'CRM_BAD_MOVEMENT: line %: unknown credit account %', m.line_no, m.cr
          using errcode = 'P0001';
      end if;

      -- Аналитики только своей организации.
      if exists (
        select 1 from (values (m.dr_counterparty_id), (m.cr_counterparty_id)) as x(id)
        where x.id is not null and not exists (
          select 1 from public.crm_counterparties c where c.id = x.id and c.org_id = v_doc.org_id)
      ) or exists (
        select 1 from (values (m.dr_item_id), (m.cr_item_id)) as x(id)
        where x.id is not null and not exists (
          select 1 from public.crm_items i where i.id = x.id and i.org_id = v_doc.org_id)
      ) or exists (
        select 1 from (values (m.dr_warehouse_id), (m.cr_warehouse_id)) as x(id)
        where x.id is not null and not exists (
          select 1 from public.crm_warehouses w where w.id = x.id and w.org_id = v_doc.org_id)
      ) then
        raise exception 'CRM_BAD_MOVEMENT: line %: analytics do not belong to the organization', m.line_no
          using errcode = 'P0001';
      end if;

      -- Заполнены ровно те аналитики, которых требует счёт.
      for s in
        select x.side, x.kind, x.value,
               exists (
                 select 1 from public.crm_account_subconto sc
                 where sc.account_id = x.account_id and sc.kind = x.kind
               ) as required
        from (values
          ('dr', 'counterparty', v_dr_id, m.dr_counterparty_id),
          ('dr', 'item', v_dr_id, m.dr_item_id),
          ('dr', 'warehouse', v_dr_id, m.dr_warehouse_id),
          ('cr', 'counterparty', v_cr_id, m.cr_counterparty_id),
          ('cr', 'item', v_cr_id, m.cr_item_id),
          ('cr', 'warehouse', v_cr_id, m.cr_warehouse_id)
        ) as x(side, kind, account_id, value)
      loop
        if s.required <> (s.value is not null) then
          raise exception 'CRM_SUBCONTO: line %: % % is %', m.line_no, s.side, s.kind,
            case when s.required then 'required' else 'not allowed' end using errcode = 'P0001';
        end if;
      end loop;

      if (v_dr_quant or v_cr_quant) <> (m.qty is not null) then
        raise exception 'CRM_QTY: line %: quantity is %', m.line_no,
          case when m.qty is null then 'required' else 'not allowed' end using errcode = 'P0001';
      end if;

      insert into public.crm_gl_entries (
        org_id, recorder_id, line_no, period, account_dr_id, account_cr_id, amount, qty, content,
        template_rule_id, source_line_no,
        dr_counterparty_id, dr_item_id, dr_warehouse_id,
        cr_counterparty_id, cr_item_id, cr_warehouse_id
      ) values (
        v_doc.org_id, p_doc_id, m.line_no, v_doc.period, v_dr_id, v_cr_id, m.amount, m.qty, m.content,
        m.rule_id, m.source_line_no,
        m.dr_counterparty_id, m.dr_item_id, m.dr_warehouse_id,
        m.cr_counterparty_id, m.cr_item_id, m.cr_warehouse_id
      );

      if m.dr_item_id is not null then
        v_items := v_items || m.dr_item_id;
      end if;
      if m.cr_item_id is not null then
        v_items := v_items || m.cr_item_id;
      end if;
    end loop;
  exception
    when invalid_text_representation or invalid_parameter_value or numeric_value_out_of_range
      or not_null_violation or foreign_key_violation or unique_violation or check_violation then
      raise exception 'CRM_BAD_MOVEMENT: line %: %', coalesce(v_current_line::text, '?'), sqlerrm
        using errcode = 'P0001';
  end;

  -- 12. Остатки по старым и новым позициям.
  perform public.crm__assert_stock(v_doc.org_id, v_items);

  -- 13. Статус.
  update public.crm_documents d set
    status = 'posted',
    posted_at = now(),
    posted_by = p_actor_user_id,
    movements_hash = p_movements_hash,
    template_version = p_template_version,
    version = d.version + 1
  where d.id = p_doc_id;

  -- 14. Локальная настройка живёт до конца транзакции, а не функции: выключаем сами.
  perform set_config('crm.posting', 'off', true);
  return public.crm__posting_result('posted', p_doc_id);
end;
$$;

create function public.crm_unpost(
  p_doc_id uuid,
  p_expected_version int,
  p_actor_user_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_doc public.crm_documents%rowtype;
  v_lock date;
  v_items uuid[];
begin
  select d.org_id into v_org from public.crm_documents d where d.id = p_doc_id;
  if not found then
    raise exception 'CRM_DOC_NOT_FOUND: document not found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text, 0));

  perform set_config('crm.posting', 'on', true);
  perform set_config('crm.actor_kind', 'human', true);

  select * into v_doc from public.crm_documents d where d.id = p_doc_id for update;
  if not found then
    raise exception 'CRM_DOC_NOT_FOUND: document not found' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.crm_org_members mem
    where mem.org_id = v_doc.org_id
      and mem.user_id = p_actor_user_id
      and mem.status = 'active'
      and mem.roles && array['owner', 'accountant']
  ) then
    raise exception 'CRM_FORBIDDEN: actor must be an active owner or accountant' using errcode = 'P0001';
  end if;

  if v_doc.status in ('draft', 'marked_deleted') then
    perform set_config('crm.posting', 'off', true);
    return public.crm__posting_result('unchanged', p_doc_id);
  end if;

  if v_doc.version is distinct from p_expected_version then
    perform set_config('crm.posting', 'off', true);
    return public.crm__posting_result('stale', p_doc_id);
  end if;

  select l.lock_date into v_lock from public.crm_period_locks l where l.org_id = v_doc.org_id;
  if v_lock is not null and v_doc.period <= v_lock then
    raise exception 'CRM_PERIOD_LOCKED: period is closed through %', v_lock using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct x.item), '{}') into v_items
  from public.crm_gl_entries e
  cross join lateral (values (e.dr_item_id), (e.cr_item_id)) as x(item)
  where e.recorder_id = p_doc_id and x.item is not null;

  delete from public.crm_gl_entries e where e.recorder_id = p_doc_id;

  perform public.crm__assert_stock(v_doc.org_id, v_items);

  update public.crm_documents d set
    status = 'draft',
    posted_at = null,
    posted_by = null,
    movements_hash = null,
    template_version = null,
    version = d.version + 1
  where d.id = p_doc_id;

  perform set_config('crm.posting', 'off', true);
  return public.crm__posting_result('unposted', p_doc_id);
end;
$$;

-- =====================================================================================
-- Отчёты
-- =====================================================================================

-- Валовые суммы по счетам (без сальдирования): сальдо считает TS-движок.
create function public.crm_osv_raw(p_org uuid, p_from date, p_to date)
returns table (
  account_id uuid,
  code text,
  opening_dr text,
  opening_cr text,
  turnover_dr text,
  turnover_cr text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.crm__require_ledger_read(p_org);
  return query
  with e as (
    select g.account_dr_id as acc, g.period as p, g.amount as dr, 0::numeric as cr
    from public.crm_gl_entries g
    where g.org_id = p_org and g.period <= p_to
    union all
    select g.account_cr_id, g.period, 0::numeric, g.amount
    from public.crm_gl_entries g
    where g.org_id = p_org and g.period <= p_to
  ),
  t as (
    select e.acc,
           coalesce(sum(e.dr) filter (where e.p < p_from), 0) as o_dr,
           coalesce(sum(e.cr) filter (where e.p < p_from), 0) as o_cr,
           coalesce(sum(e.dr) filter (where e.p >= p_from), 0) as t_dr,
           coalesce(sum(e.cr) filter (where e.p >= p_from), 0) as t_cr
    from e
    group by e.acc
  )
  select a.id, a.code,
         round(t.o_dr, 2)::text, round(t.o_cr, 2)::text,
         round(t.t_dr, 2)::text, round(t.t_cr, 2)::text
  from t
  join public.crm_accounts a on a.id = t.acc and a.org_id = p_org
  where t.o_dr <> 0 or t.o_cr <> 0 or t.t_dr <> 0 or t.t_cr <> 0
  order by a.code;
end;
$$;

-- «Книги сходятся»: ровно 7 проверок, восьмую (хеши) считает TS.
create function public.crm_books_check(p_org uuid)
returns table (check_id text, ok boolean, problem_count int, sample jsonb)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.crm__require_ledger_read(p_org);
  return query
  with bad as (
    select 'posted_have_entries'::text as cid, d.id::text as pid
    from public.crm_documents d
    where d.org_id = p_org and d.status = 'posted'
      and not exists (select 1 from public.crm_gl_entries e where e.recorder_id = d.id)
    union all
    select 'entries_belong_to_posted', e.id::text
    from public.crm_gl_entries e
    join public.crm_documents d on d.id = e.recorder_id
    where e.org_id = p_org and d.status <> 'posted'
    union all
    select 'entry_period_matches_doc', e.id::text
    from public.crm_gl_entries e
    join public.crm_documents d on d.id = e.recorder_id
    where e.org_id = p_org and d.period <> e.period
    union all
    select 'no_negative_stock', b.item_id::text
    from public.crm_stock_balances(p_org, null, null) b
    where b.qty::numeric < 0
       or b.amount::numeric < 0
       or (b.qty::numeric = 0 and b.amount::numeric <> 0)
    union all
    select distinct 'subconto_filled', e.id::text
    from public.crm_gl_entries e
    cross join lateral (values
      ('counterparty', e.account_dr_id, e.dr_counterparty_id),
      ('item', e.account_dr_id, e.dr_item_id),
      ('warehouse', e.account_dr_id, e.dr_warehouse_id),
      ('counterparty', e.account_cr_id, e.cr_counterparty_id),
      ('item', e.account_cr_id, e.cr_item_id),
      ('warehouse', e.account_cr_id, e.cr_warehouse_id)
    ) as x(kind, account_id, value)
    where e.org_id = p_org
      and (exists (
        select 1 from public.crm_account_subconto sc
        where sc.account_id = x.account_id and sc.kind = x.kind
      )) <> (x.value is not null)
    union all
    select 'technical_0000_zero', a.id::text
    from public.crm_accounts a
    where a.org_id = p_org and a.code = '0000'
      and coalesce((select sum(e.amount) from public.crm_gl_entries e
                    where e.org_id = p_org and e.account_dr_id = a.id), 0)
       <> coalesce((select sum(e.amount) from public.crm_gl_entries e
                    where e.org_id = p_org and e.account_cr_id = a.id), 0)
    union all
    select 'posted_have_hash', d.id::text
    from public.crm_documents d
    where d.org_id = p_org and d.status = 'posted' and d.movements_hash is null
  ),
  numbered as (
    select bad.cid, bad.pid, row_number() over (partition by bad.cid order by bad.pid) as rn
    from bad
  )
  select c.cid,
         count(n.pid) = 0,
         count(n.pid)::int,
         coalesce(jsonb_agg(n.pid order by n.rn) filter (where n.rn <= 5), '[]'::jsonb)
  from (values
    ('posted_have_entries', 1),
    ('entries_belong_to_posted', 2),
    ('entry_period_matches_doc', 3),
    ('no_negative_stock', 4),
    ('subconto_filled', 5),
    ('technical_0000_zero', 6),
    ('posted_have_hash', 7)
  ) as c(cid, ord)
  left join numbered n on n.cid = c.cid
  group by c.cid, c.ord
  order by c.ord;
end;
$$;

-- =====================================================================================
-- RLS
-- =====================================================================================

alter table public.crm_doc_sequences enable row level security;
alter table public.crm_documents enable row level security;
alter table public.crm_document_lines enable row level security;
alter table public.crm_gl_entries enable row level security;
alter table public.crm_period_locks enable row level security;
alter table public.crm_period_lock_log enable row level security;

create policy crm_documents_select on public.crm_documents
  for select to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));
create policy crm_documents_insert on public.crm_documents
  for insert to authenticated
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'accountant'])));
create policy crm_documents_update on public.crm_documents
  for update to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'accountant'])))
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'accountant'])));

create policy crm_document_lines_select on public.crm_document_lines
  for select to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));
create policy crm_document_lines_insert on public.crm_document_lines
  for insert to authenticated
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'accountant'])));
create policy crm_document_lines_update on public.crm_document_lines
  for update to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'accountant'])))
  with check (org_id in (select public.crm_org_ids_with_role(array['owner', 'accountant'])));
create policy crm_document_lines_delete on public.crm_document_lines
  for delete to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'accountant'])));

create policy crm_gl_entries_select on public.crm_gl_entries
  for select to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));

create policy crm_period_locks_select on public.crm_period_locks
  for select to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));

create policy crm_period_lock_log_select on public.crm_period_lock_log
  for select to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin', 'accountant'])));

-- =====================================================================================
-- Права на таблицы
-- =====================================================================================

revoke all on public.crm_doc_sequences from anon, authenticated;
revoke all on public.crm_documents from anon;
revoke all on public.crm_document_lines from anon;
revoke all on public.crm_gl_entries from anon;
revoke all on public.crm_period_locks from anon;
revoke all on public.crm_period_lock_log from anon;

revoke truncate, trigger, references, maintain on public.crm_doc_sequences from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_documents from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_document_lines from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_gl_entries from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_period_locks from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_period_lock_log from anon, authenticated;

revoke delete on public.crm_documents from authenticated;
revoke insert, update, delete on public.crm_gl_entries from authenticated;
revoke insert, update, delete on public.crm_period_locks from authenticated;
revoke insert, update, delete on public.crm_period_lock_log from authenticated, service_role;

revoke truncate on public.crm_documents from service_role;
revoke truncate on public.crm_document_lines from service_role;
revoke truncate on public.crm_gl_entries from service_role;
revoke truncate on public.crm_period_locks from service_role;
revoke truncate on public.crm_period_lock_log from service_role;

-- =====================================================================================
-- Права на функции
-- =====================================================================================

revoke execute on function public.crm_documents_a_guard() from public, anon, authenticated;
revoke execute on function public.crm_documents_b_derive() from public, anon, authenticated;
revoke execute on function public.crm_b_lines_parent() from public, anon, authenticated;
revoke execute on function public.crm_lines_touch_document() from public, anon, authenticated;
revoke execute on function public.crm_gl_guard() from public, anon, authenticated;
revoke execute on function public.crm_gl_forbid_truncate() from public, anon, authenticated;
revoke execute on function public.crm_forbid_truncate() from public, anon, authenticated;
revoke execute on function public.crm_lock_log_append_only() from public, anon, authenticated;

revoke execute on function public.crm__claim_number_unchecked(uuid, text, date)
  from public, anon, authenticated, service_role;

-- Служебные помощники RPC проведения: они SECURITY INVOKER, их зовёт service_role.
revoke execute on function public.crm__assert_stock(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.crm__assert_stock(uuid, uuid[]) to service_role;
revoke execute on function public.crm__posting_result(text, uuid) from public, anon, authenticated;
grant execute on function public.crm__posting_result(text, uuid) to service_role;

revoke execute on function public.crm_apply_posting(uuid, int, jsonb, text, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.crm_apply_posting(uuid, int, jsonb, text, uuid, text, jsonb) to service_role;
revoke execute on function public.crm_unpost(uuid, int, uuid) from public, anon, authenticated;
grant execute on function public.crm_unpost(uuid, int, uuid) to service_role;

-- Помощники функций, которые работают от имени пользователя: без EXECUTE у него они не вызовутся.
revoke execute on function public.crm__existing_draft(uuid, uuid) from public, anon;
grant execute on function public.crm__existing_draft(uuid, uuid) to authenticated, service_role;
revoke execute on function public.crm__require_ledger_read(uuid) from public, anon;
grant execute on function public.crm__require_ledger_read(uuid) to authenticated, service_role;

revoke execute on function public.crm_claim_number(uuid, text, date) from public, anon;
grant execute on function public.crm_claim_number(uuid, text, date) to authenticated, service_role;
revoke execute on function public.crm_set_period_lock(uuid, date, text) from public, anon;
grant execute on function public.crm_set_period_lock(uuid, date, text) to authenticated;
revoke execute on function public.crm_save_draft(uuid, int, jsonb, jsonb) from public, anon;
grant execute on function public.crm_save_draft(uuid, int, jsonb, jsonb) to authenticated, service_role;
revoke execute on function public.crm_stock_balances(uuid, uuid[], uuid) from public, anon;
grant execute on function public.crm_stock_balances(uuid, uuid[], uuid) to authenticated, service_role;
revoke execute on function public.crm_osv_raw(uuid, date, date) from public, anon;
grant execute on function public.crm_osv_raw(uuid, date, date) to authenticated, service_role;
revoke execute on function public.crm_books_check(uuid) from public, anon;
grant execute on function public.crm_books_check(uuid) to authenticated, service_role;

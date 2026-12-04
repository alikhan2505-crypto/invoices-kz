-- supabase/migrations/crm_01_core.sql
-- CRM этап 1а, ядро: организации, участники с ролями, приглашения (только таблица), хелперы RLS.
-- Спецификация docs/superpowers/specs/2026-11-29-crm-invoices-kz-design.md, разделы 2.5, 3.1, 3.2;
-- контракт docs/superpowers/plans/2026-11-29-crm-stage-1a.md, раздел 2.3 «crm_01_core.sql».
-- Все функции crm_% с set search_path = '' и полностью квалифицированными именами (временная таблица
-- не подменит crm_org_members внутри DEFINER-хелпера). Проверки роли сессии только в SECURITY INVOKER.
-- Применять первым: crm_01 -> crm_02 -> crm_03; откат crm_01_core_rollback.sql последним.

-- =====================================================================================
-- Общие триггерные функции
-- =====================================================================================

create function public.crm_set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Общий страж идентичности строки (SECURITY INVOKER: current_user = роль сессии).
-- INSERT не-служебной сессией: created_by := auth.uid() (если колонка есть), created_at := now().
-- UPDATE любой ролью: id, org_id, created_by, created_at (у строк документа ещё document_id) неизменны.
create function public.crm_guard_row_identity() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_service boolean := current_user in ('service_role', 'postgres');
begin
  if tg_op = 'INSERT' then
    if not v_service then
      new.created_at := now();
      if tg_table_name <> 'crm_document_lines' then
        new.created_by := auth.uid();
      end if;
    end if;
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id
     or new.org_id is distinct from old.org_id
     or new.created_at is distinct from old.created_at then
    raise exception 'CRM_FORBIDDEN: id, org_id and created_at are immutable on %', tg_table_name
      using errcode = 'P0001';
  end if;
  if tg_table_name = 'crm_document_lines' then
    if new.document_id is distinct from old.document_id then
      raise exception 'CRM_FORBIDDEN: document_id of a document line is immutable'
        using errcode = 'P0001';
    end if;
  else
    if new.created_by is distinct from old.created_by then
      raise exception 'CRM_FORBIDDEN: created_by is immutable on %', tg_table_name
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- =====================================================================================
-- Таблицы
-- =====================================================================================

create table public.crm_organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  bin text null check (bin ~ '^[0-9]{12}$'),
  kind text not null default 'TOO' check (kind in ('TOO', 'IP', 'AO', 'OTHER')),
  vat_payer boolean not null default false,
  vat_registered_on date null,
  tax_regime text not null default 'general' check (tax_regime in ('general', 'simplified', 'retail', 'other')),
  calendar_kind text not null default 'five_day' check (calendar_kind in ('five_day', 'six_day')),
  legacy_owner_user_id uuid null unique references auth.users(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.crm_org_members (
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  roles text[] not null check (
    cardinality(roles) > 0
    and roles <@ array['owner', 'admin', 'accountant', 'hr', 'sales', 'production', 'approver', 'viewer']
  ),
  department_ids uuid[] not null default '{}',
  employee_id uuid null,
  status text not null default 'active' check (status in ('active', 'invited', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index crm_org_members_user_idx on public.crm_org_members (user_id);

create table public.crm_org_invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.crm_organizations(id) on delete cascade,
  email text not null,
  token_sha256 text not null unique,
  roles text[] not null check (
    cardinality(roles) > 0
    and roles <@ array['owner', 'admin', 'accountant', 'hr', 'sales', 'production', 'approver', 'viewer']
  ),
  expires_at timestamptz not null,
  accepted_at timestamptz null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (id, org_id)
);

create index crm_org_invitations_org_idx on public.crm_org_invitations (org_id);

-- =====================================================================================
-- Хелперы RLS (SECURITY DEFINER: читают crm_org_members без RLS, без рекурсии политик)
-- =====================================================================================

create function public.crm_my_org_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id
  from public.crm_org_members m
  where m.user_id = auth.uid()
    and m.status = 'active'
$$;

create function public.crm_org_ids_with_role(p_roles text[]) returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id
  from public.crm_org_members m
  where m.user_id = auth.uid()
    and m.status = 'active'
    and m.roles && p_roles
$$;

-- =====================================================================================
-- Управление участниками
-- =====================================================================================

create function public.crm_set_member_roles(p_org uuid, p_user uuid, p_roles text[]) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_roles text[];
  v_target_roles text[];
begin
  if v_uid is null then
    raise exception 'CRM_NOT_AUTHENTICATED: no authenticated user' using errcode = 'P0001';
  end if;

  -- Сериализует все изменения состава одной организации (гонка «два owner снимают друг друга»).
  perform 1 from public.crm_organizations o where o.id = p_org for update;

  select m.roles into v_caller_roles
  from public.crm_org_members m
  where m.org_id = p_org and m.user_id = v_uid and m.status = 'active';

  if v_caller_roles is null or not (v_caller_roles && array['owner', 'admin']) then
    raise exception 'CRM_FORBIDDEN: only owner or admin can change member roles' using errcode = 'P0001';
  end if;

  if p_roles is null
     or cardinality(p_roles) = 0
     or not (p_roles <@ array['owner', 'admin', 'accountant', 'hr', 'sales', 'production', 'approver', 'viewer']) then
    raise exception 'CRM_BAD_ROLES: roles must be a non-empty subset of the role list' using errcode = 'P0001';
  end if;

  select m.roles into v_target_roles
  from public.crm_org_members m
  where m.org_id = p_org and m.user_id = p_user
  for update;

  if not found then
    raise exception 'CRM_FORBIDDEN: member not found' using errcode = 'P0001';
  end if;

  if ('owner' = any (v_target_roles) or 'owner' = any (p_roles) or p_user = v_uid)
     and not ('owner' = any (v_caller_roles)) then
    raise exception 'CRM_FORBIDDEN: only an owner can change owners or their own roles' using errcode = 'P0001';
  end if;

  update public.crm_org_members m
  set roles = p_roles, updated_at = now()
  where m.org_id = p_org and m.user_id = p_user;

  if not exists (
    select 1 from public.crm_org_members m
    where m.org_id = p_org and m.status = 'active' and 'owner' = any (m.roles)
  ) then
    raise exception 'CRM_LAST_OWNER: an organization must keep at least one active owner' using errcode = 'P0001';
  end if;
end;
$$;

create function public.crm_disable_member(p_org uuid, p_user uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_roles text[];
  v_target_roles text[];
begin
  if v_uid is null then
    raise exception 'CRM_NOT_AUTHENTICATED: no authenticated user' using errcode = 'P0001';
  end if;

  perform 1 from public.crm_organizations o where o.id = p_org for update;

  select m.roles into v_caller_roles
  from public.crm_org_members m
  where m.org_id = p_org and m.user_id = v_uid and m.status = 'active';

  if v_caller_roles is null or not (v_caller_roles && array['owner', 'admin']) then
    raise exception 'CRM_FORBIDDEN: only owner or admin can disable members' using errcode = 'P0001';
  end if;

  select m.roles into v_target_roles
  from public.crm_org_members m
  where m.org_id = p_org and m.user_id = p_user
  for update;

  if not found then
    raise exception 'CRM_FORBIDDEN: member not found' using errcode = 'P0001';
  end if;

  if ('owner' = any (v_target_roles) or p_user = v_uid)
     and not ('owner' = any (v_caller_roles)) then
    raise exception 'CRM_FORBIDDEN: only an owner can disable an owner or themselves' using errcode = 'P0001';
  end if;

  update public.crm_org_members m
  set status = 'disabled', updated_at = now()
  where m.org_id = p_org and m.user_id = p_user;

  if not exists (
    select 1 from public.crm_org_members m
    where m.org_id = p_org and m.status = 'active' and 'owner' = any (m.roles)
  ) then
    raise exception 'CRM_LAST_OWNER: an organization must keep at least one active owner' using errcode = 'P0001';
  end if;
end;
$$;

-- Привилегированные колонки организации (ОБЯЗАТЕЛЬНО SECURITY INVOKER: проверка current_user).
create function public.crm_protect_org_privileged() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('service_role', 'postgres') then
    if new.id is distinct from old.id
       or new.legacy_owner_user_id is distinct from old.legacy_owner_user_id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'CRM_FORBIDDEN: id, legacy_owner_user_id, created_by and created_at are immutable'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- =====================================================================================
-- Триггеры
-- =====================================================================================

create trigger crm_protect_org_privileged
  before update on public.crm_organizations
  for each row execute function public.crm_protect_org_privileged();

create trigger crm_z_set_updated_at
  before update on public.crm_organizations
  for each row execute function public.crm_set_updated_at();

create trigger crm_z_set_updated_at
  before update on public.crm_org_members
  for each row execute function public.crm_set_updated_at();

create trigger crm_a_guard_identity
  before insert or update on public.crm_org_invitations
  for each row execute function public.crm_guard_row_identity();

-- =====================================================================================
-- RLS
-- =====================================================================================

alter table public.crm_organizations enable row level security;
alter table public.crm_org_members enable row level security;
alter table public.crm_org_invitations enable row level security;

create policy crm_organizations_select on public.crm_organizations
  for select to authenticated
  using (id in (select public.crm_my_org_ids()));

create policy crm_organizations_update on public.crm_organizations
  for update to authenticated
  using (id in (select public.crm_org_ids_with_role(array['owner', 'admin'])))
  with check (id in (select public.crm_org_ids_with_role(array['owner', 'admin'])));

create policy crm_org_members_select on public.crm_org_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or org_id in (select public.crm_org_ids_with_role(array['owner', 'admin']))
  );

create policy crm_org_invitations_select on public.crm_org_invitations
  for select to authenticated
  using (org_id in (select public.crm_org_ids_with_role(array['owner', 'admin'])));

-- =====================================================================================
-- Права на таблицы
-- =====================================================================================

revoke all on public.crm_organizations from anon;
revoke all on public.crm_org_members from anon;
revoke all on public.crm_org_invitations from anon;

revoke truncate, trigger, references, maintain on public.crm_organizations from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_org_members from anon, authenticated;
revoke truncate, trigger, references, maintain on public.crm_org_invitations from anon, authenticated;

revoke insert, delete on public.crm_organizations from authenticated;
revoke insert, update, delete on public.crm_org_members from authenticated, anon;
revoke insert, update, delete on public.crm_org_invitations from authenticated, anon;

revoke truncate on public.crm_org_members from service_role;

-- =====================================================================================
-- Права на функции (дефолтные гранты Supabase дают EXECUTE anon/authenticated/service_role)
-- =====================================================================================

revoke execute on function public.crm_set_updated_at() from public, anon, authenticated;
revoke execute on function public.crm_guard_row_identity() from public, anon, authenticated;
revoke execute on function public.crm_protect_org_privileged() from public, anon, authenticated;

revoke execute on function public.crm_my_org_ids() from public, anon;
grant execute on function public.crm_my_org_ids() to authenticated, service_role;

revoke execute on function public.crm_org_ids_with_role(text[]) from public, anon;
grant execute on function public.crm_org_ids_with_role(text[]) to authenticated, service_role;

revoke execute on function public.crm_set_member_roles(uuid, uuid, text[]) from public, anon;
grant execute on function public.crm_set_member_roles(uuid, uuid, text[]) to authenticated, service_role;

revoke execute on function public.crm_disable_member(uuid, uuid) from public, anon;
grant execute on function public.crm_disable_member(uuid, uuid) to authenticated, service_role;

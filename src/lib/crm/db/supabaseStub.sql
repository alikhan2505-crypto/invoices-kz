-- src/lib/crm/db/supabaseStub.sql
-- Минимальная копия окружения Supabase для PGlite-стенда CRM (план 2026-11-29-crm-stage-1a, A1).
-- Исполняется суперпользователем PGlite (postgres) ДО миграций crm_*.
-- Роли, дефолтные гранты (в том числе EXECUTE на функции для anon/authenticated/service_role,
-- как в Supabase), схема auth с auth.users, auth.uid()/auth.role() в прод-форме Supabase,
-- и две существующие таблицы, на которые опираются миграции: profiles и salon_sites.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (id uuid primary key, email text);

-- nullif ДО приведения к json: после первой транзакции asUser (set_config с is_local=true)
-- current_setting возвращает '' вместо NULL, и ''::json падает (проверено в PGlite 0.5.16).
-- Повторяет прод-версию Supabase.
create function auth.uid() returns uuid language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                     (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;

create function auth.role() returns text language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                     (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text $$;

grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users(id),
  email text,
  company_name text,
  bin_iin text,
  vat_type text,
  is_admin boolean default false
);

create table public.salon_sites (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  constraint salon_sites_slug_reserved check (slug not in ('www','api','app','admin','mail','smtp','ftp','cdn','static','invoices','shop','pay','kaspi','agent','salon','docs','my','wb','bot','cfo'))
);

-- supabase/migrations/salon_crm_link.sql
-- Связка «салон → учёт CRM» (12.2026): визит клиента превращается в черновик реализации в CRM.
-- Только добавление: ни одна существующая колонка и ограничение не меняются. Применять целиком, одной транзакцией.

begin;

-- Организация CRM, на которую идёт выручка салона. Назначает только админ (/admin/site-generator).
alter table public.salon_sites
  add column crm_org_id uuid null references public.crm_organizations(id) on delete set null;

-- Сумма визита (владелец подтверждает её на вечерней сверке), время подтверждения и ссылка на
-- черновик реализации. Один визит попадает максимум в один документ.
alter table public.salon_bookings
  add column amount numeric(19,2) null check (amount >= 0),
  add column visit_confirmed_at timestamptz null,
  add column crm_document_id uuid null references public.crm_documents(id) on delete set null;

create unique index salon_bookings_crm_document_uidx
  on public.salon_bookings (crm_document_id) where crm_document_id is not null;

-- Клиентов салона различаем по телефону (цифры, формат 7XXXXXXXXXX).
alter table public.crm_counterparties
  add column phone text null check (phone is null or phone ~ '^[0-9]{10,15}$');

create unique index crm_counterparties_phone_per_org
  on public.crm_counterparties (org_id, phone) where phone is not null;

commit;

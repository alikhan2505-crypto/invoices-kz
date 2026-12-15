-- supabase/migrations/salon_crm_link_rollback.sql
-- Откат salon_crm_link.sql. ВНИМАНИЕ: теряются суммы визитов, ссылки на документы и телефоны контрагентов.

begin;
drop index if exists public.crm_counterparties_phone_per_org;
alter table public.crm_counterparties drop column if exists phone;
drop index if exists public.salon_bookings_crm_document_uidx;
alter table public.salon_bookings
  drop column if exists crm_document_id,
  drop column if exists visit_confirmed_at,
  drop column if exists amount;
alter table public.salon_sites drop column if exists crm_org_id;
commit;

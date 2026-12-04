-- supabase/migrations/crm_02_refs_rollback.sql
-- Откат crm_02_refs.sql. Применять после crm_03_ledger_rollback.sql и до crm_01_core_rollback.sql.
-- ВНИМАНИЕ: удаляет справочники всех организаций CRM вместе с данными.

drop function if exists public.crm_bootstrap() cascade;
drop function if exists public.crm__seed_org_refs(uuid) cascade;

drop table if exists public.crm_items cascade;
drop table if exists public.crm_counterparties cascade;
drop table if exists public.crm_warehouses cascade;
drop table if exists public.crm_units cascade;
drop table if exists public.crm_account_subconto cascade;
drop table if exists public.crm_accounts cascade;
drop table if exists public.crm_ref_coa_template cascade;

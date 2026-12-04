-- supabase/migrations/crm_01_core_rollback.sql
-- Откат crm_01_core.sql. Применять последним: 03, затем 02, затем этот файл.
-- ВНИМАНИЕ: удаляет организации CRM, участников и приглашения вместе с данными.

drop function if exists public.crm_disable_member(uuid, uuid) cascade;
drop function if exists public.crm_set_member_roles(uuid, uuid, text[]) cascade;

drop table if exists public.crm_org_invitations cascade;
drop table if exists public.crm_org_members cascade;
drop table if exists public.crm_organizations cascade;

drop function if exists public.crm_org_ids_with_role(text[]) cascade;
drop function if exists public.crm_my_org_ids() cascade;
drop function if exists public.crm_protect_org_privileged() cascade;
drop function if exists public.crm_guard_row_identity() cascade;
drop function if exists public.crm_set_updated_at() cascade;

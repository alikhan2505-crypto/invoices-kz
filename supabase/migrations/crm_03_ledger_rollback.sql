-- supabase/migrations/crm_03_ledger_rollback.sql
-- Откат crm_03_ledger.sql. Применять первым: этот файл, затем 02, затем 01.
-- ВНИМАНИЕ: удаляет документы, проводки, блокировки периода и их журнал всех организаций CRM.

drop function if exists public.crm_books_check(uuid) cascade;
drop function if exists public.crm_osv_raw(uuid, date, date) cascade;
drop function if exists public.crm_unpost(uuid, int, uuid) cascade;
drop function if exists public.crm_apply_posting(uuid, int, jsonb, text, uuid, text, jsonb) cascade;
drop function if exists public.crm__posting_result(text, uuid) cascade;
drop function if exists public.crm__assert_stock(uuid, uuid[]) cascade;
drop function if exists public.crm_stock_balances(uuid, uuid[], uuid) cascade;
drop function if exists public.crm__require_ledger_read(uuid) cascade;
drop function if exists public.crm_save_draft(uuid, int, jsonb, jsonb) cascade;
drop function if exists public.crm__existing_draft(uuid, uuid) cascade;
drop function if exists public.crm_set_period_lock(uuid, date, text) cascade;

drop table if exists public.crm_period_lock_log cascade;
drop table if exists public.crm_period_locks cascade;
drop table if exists public.crm_gl_entries cascade;
drop table if exists public.crm_document_lines cascade;
drop table if exists public.crm_documents cascade;
drop table if exists public.crm_doc_sequences cascade;

drop function if exists public.crm_claim_number(uuid, text, date) cascade;
drop function if exists public.crm__claim_number_unchecked(uuid, text, date) cascade;
drop function if exists public.crm_documents_a_guard() cascade;
drop function if exists public.crm_documents_b_derive() cascade;
drop function if exists public.crm_b_lines_parent() cascade;
drop function if exists public.crm_lines_touch_document() cascade;
drop function if exists public.crm_gl_guard() cascade;
drop function if exists public.crm_gl_forbid_truncate() cascade;
drop function if exists public.crm_forbid_truncate() cascade;
drop function if exists public.crm_lock_log_append_only() cascade;

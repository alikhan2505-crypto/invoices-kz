-- 21.12.2026: подсказки в кабинете («попробуйте соседний сервис»), спека
-- docs/superpowers/specs/2026-12-21-cabinet-hints-design.md. Одна строка на пару
-- «человек, подсказка»: первый показ, нажатие основной кнопки, «Скрыть». Из неё же
-- считается отчёт маркетинга. RLS включён, политик нет: доступ только service-role
-- через /api/cabinet-hints.
create table if not exists public.cabinet_hints (
  user_id uuid not null references public.profiles(id) on delete cascade,
  hint text not null check (hint in ('avr', 'bin_watch', 'reminder')),
  first_shown_at timestamptz not null default now(),
  clicked_at timestamptz,
  dismissed_at timestamptz,
  invoice_id uuid,
  primary key (user_id, hint)
);
alter table public.cabinet_hints enable row level security;

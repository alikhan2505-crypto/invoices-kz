-- crm: поддомен CRM (этап 1а, 29.11.2026), салону такой slug не выдаём. Тот же список, что
-- PLATFORM_SUBDOMAINS в src/proxy.ts (паритет проверяет src/lib/salonSlugReserve.test.ts).
-- Порядок: после crm_01 → crm_02 → crm_03 (см. README, раздел «CRM, этап 1а»); сначала SQL, потом деплой.
-- до применения: select id from salon_sites where slug='crm' должно быть пусто (проверено read-only 29.11: пусто);
-- иначе add constraint упадёт на существующей строке.
-- Откат: тот же drop и add со списком из salon_slug_reserve_cfo.sql (без 'crm').
alter table public.salon_sites drop constraint salon_sites_slug_reserved;
alter table public.salon_sites add constraint salon_sites_slug_reserved check (slug not in ('www', 'api', 'app', 'admin', 'mail', 'smtp', 'ftp', 'cdn', 'static', 'invoices', 'shop', 'pay', 'kaspi', 'agent', 'salon', 'docs', 'my', 'wb', 'bot', 'cfo', 'crm'));

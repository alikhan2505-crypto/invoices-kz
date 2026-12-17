-- 29.11.2026 (решение основателя): тем, кто пришёл из бесплатных инструментов КП, АВР и
-- накладной, пробный период = «Базовый» + КП, АВР и накладные (без ИИ-агента и Kaspi Bot).
-- Флаг ставит только сервер (/api/onboarding/grant, service role) вместе с первым
-- trial_expires_at; пользователь сам его не включит: protect_profile_privileged_columns
-- обнуляет его при INSERT и возвращает старое значение при UPDATE.
--
-- 15.12.2026: тело функции ниже заменено живым определением из базы
-- (pg_get_functiondef('public.protect_profile_privileged_columns'::regproc)). Раньше здесь
-- лежала старая версия без doc_credits/doc_credits_expires_at (пакет 990 ₸): повторный
-- прогон этого файла ослабил бы защиту, и пользователь смог бы сам начислить себе пакет.
-- Колонки пакета добавляет doc_credits.sql (он же пересоздаёт функцию); plpgsql проверяет
-- поля NEW только при срабатывании триггера, так что на чистой базе порядок файлов не важен.
alter table public.profiles add column if not exists trial_docs boolean not null default false;

create or replace function public.protect_profile_privileged_columns()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF public.is_admin_user(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.plan := 'free';
    NEW.plan_expires_at := NULL;
    NEW.is_admin := false;
    NEW.kaspi_wallet_balance := 0;
    NEW.bonus_expires_at := NULL;
    NEW.trial_expires_at := NULL;
    NEW.trial_docs := false;
    NEW.doc_credits := 0;
    NEW.doc_credits_expires_at := NULL;
    NEW.welcome_bonus_claimed_at := NULL;
    NEW.referred_by := NULL;
    NEW.promo_granted_at := NULL;
    NEW.telegram_chat_id := NULL;
    NEW.telegram_connect_token := NULL;
    NEW.telegram_test_sent_at := NULL;
    NEW.notification_prefs := NULL;
    NEW.referral_count := 0;
    NEW.referral_code := substring(gen_random_uuid()::text, 1, 8);
    NEW.created_at := now() at time zone 'utc';
    RETURN NEW;
  END IF;

  NEW.plan := OLD.plan;
  NEW.plan_expires_at := OLD.plan_expires_at;
  NEW.is_admin := OLD.is_admin;
  NEW.kaspi_wallet_balance := OLD.kaspi_wallet_balance;
  NEW.bonus_expires_at := OLD.bonus_expires_at;
  NEW.trial_expires_at := OLD.trial_expires_at;
  NEW.trial_docs := OLD.trial_docs;
  NEW.doc_credits := OLD.doc_credits;
  NEW.doc_credits_expires_at := OLD.doc_credits_expires_at;
  NEW.welcome_bonus_claimed_at := OLD.welcome_bonus_claimed_at;
  NEW.referred_by := OLD.referred_by;
  NEW.promo_granted_at := OLD.promo_granted_at;
  NEW.telegram_chat_id := OLD.telegram_chat_id;
  NEW.telegram_connect_token := OLD.telegram_connect_token;
  NEW.telegram_test_sent_at := OLD.telegram_test_sent_at;
  NEW.notification_prefs := OLD.notification_prefs;
  NEW.referral_count := OLD.referral_count;
  NEW.referral_code := OLD.referral_code;
  NEW.created_at := OLD.created_at;

  RETURN NEW;
END;
$function$;

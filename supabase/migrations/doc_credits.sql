-- 29.11.2026 (решение основателя): разовый пакет «10 документов за 990 ₸» без подписки.
-- Документы — КП, АВР и накладные в бесплатных инструментах сверх 3 бесплатных в квартал,
-- для вошедшего аккаунта, 90 дней с покупки. Пакет оплачивается обычной строкой
-- payment_requests (plan = 'docs10'), начисляет его checkAndSettlePlanPayment через
-- grant_doc_pack, тратит /api/tools/kp/quota и /api/tools/doc-quota через consume_doc_credit.

alter table public.profiles add column if not exists doc_credits integer not null default 0;
alter table public.profiles add column if not exists doc_credits_expires_at timestamptz;
do $$ begin
  alter table public.profiles add constraint profiles_doc_credits_nonneg check (doc_credits >= 0);
exception when duplicate_object then null; end $$;

-- Начислить пакет. Остаток прежнего пакета сохраняется, если он ещё не истёк;
-- срок — 90 дней от этой покупки. Только сервер (service_role).
create or replace function public.grant_doc_pack(p_user uuid, p_count integer, p_days integer)
returns table (credits integer, expires_at timestamptz)
language sql
security definer
set search_path to 'public'
as $$
  update public.profiles
     set doc_credits = (case when doc_credits_expires_at is not null and doc_credits_expires_at > now() then doc_credits else 0 end) + p_count,
         doc_credits_expires_at = now() + make_interval(days => p_days)
   where id = p_user
  returning doc_credits, doc_credits_expires_at;
$$;

-- Потратить один документ пакета. Возвращает остаток после списания или -1, если пакета нет
-- или он истёк. Одной командой: параллельные клики не уведут счётчик ниже нуля.
create or replace function public.consume_doc_credit(p_user uuid)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare left_after integer;
begin
  update public.profiles
     set doc_credits = doc_credits - 1
   where id = p_user and doc_credits > 0 and doc_credits_expires_at is not null and doc_credits_expires_at > now()
  returning doc_credits into left_after;
  return coalesce(left_after, -1);
end;
$$;

revoke all on function public.grant_doc_pack(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.consume_doc_credit(uuid) from public, anon, authenticated;
grant execute on function public.grant_doc_pack(uuid, integer, integer) to service_role;
grant execute on function public.consume_doc_credit(uuid) to service_role;

-- Пользователь не может начислить себе документы прямой записью в profiles.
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

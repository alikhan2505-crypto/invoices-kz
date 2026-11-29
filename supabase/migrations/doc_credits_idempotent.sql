-- 29.11.2026, после ревью: начисление пакета документов идемпотентно и привязано к оплате.
-- grant_doc_pack(p_payment_id) в одной транзакции помечает строку payment_requests
-- (credits_granted_at) и прибавляет документы. Повтор после таймаута или из крона не
-- начислит второй раз; оплаченная строка без пометки — сигнал «не начислено», её добирают
-- /api/tools/*-quota (для своего пользователя), крон kaspi-poll и показывает сверка оплат.
alter table public.payment_requests add column if not exists credits_granted_at timestamptz;

drop function if exists public.grant_doc_pack(uuid, integer, integer);

create or replace function public.grant_doc_pack(p_payment_id uuid, p_count integer, p_days integer)
returns table (granted boolean, credits integer, expires_at timestamptz)
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_user uuid;
begin
  update public.payment_requests
     set credits_granted_at = now()
   where id = p_payment_id and plan = 'docs10' and status in ('paid', 'activated') and credits_granted_at is null
  returning user_id into v_user;

  if v_user is null then
    -- Уже начислено (или строка не оплаченный пакет): ничего не меняем, отдаём текущий остаток.
    return query
      select false, p.doc_credits, p.doc_credits_expires_at
        from public.payment_requests r join public.profiles p on p.id = r.user_id
       where r.id = p_payment_id;
    return;
  end if;

  return query
    update public.profiles
       set doc_credits = (case when doc_credits_expires_at is not null and doc_credits_expires_at > now() then doc_credits else 0 end) + p_count,
           doc_credits_expires_at = now() + make_interval(days => p_days)
     where id = v_user
    returning true, doc_credits, doc_credits_expires_at;
end;
$$;

revoke all on function public.grant_doc_pack(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.grant_doc_pack(uuid, integer, integer) to service_role;

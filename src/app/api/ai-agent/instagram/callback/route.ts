import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { verifyOAuthState } from '@/lib/aiAgent/oauthState'
import { getKey } from '@/lib/aiAgent/connection'
import { encryptAtRest } from '@/lib/kaspiPay/crypto'
import { markLaunchedIfLive } from '@/lib/aiAgent/launchMark'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Instagram redirects the BROWSER here after the user authorizes -- no
// Authorization header available (this is a real navigation, not our own
// fetch), so the user is identified via the signed `state` param instead
// (Task 4's oauthState, not a session cookie this codebase doesn't use for
// API routes). Real Instagram Business Login flow, confirmed against
// Meta's own docs/examples 2026-08-15: authorize -> code -> short-lived
// token (api.instagram.com/oauth/access_token) -> long-lived token
// (graph.instagram.com/access_token?grant_type=ig_exchange_token) -> /me
// for the connected account's identity. VERIFY the exact request/response
// shape live against a real registered app before the first real connect
// attempt -- Meta's documentation for this specific multi-step exchange
// was not fully cross-confirmed during planning (the authorize step was
// confirmed live; the two-step token exchange below matches this
// codebase's best available reference for the flow, not a live-tested
// round trip).
export async function GET(req: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://www.invoices.kz'
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  const oauthError = req.nextUrl.searchParams.get('error')

  // Куда вернуть при ошибке: в мастер, если подключение начато оттуда
  // (returnTo в подписанном state), иначе на настройки, как раньше. state
  // проверяется ПЕРВЫМ, ещё до error/code: отмена на экране согласия
  // Instagram приходит с error и тем же state, и раньше такой владелец
  // выпадал из мастера на «Каналы» (B2). returnTo -- только из закрытого
  // списка под HMAC-подписью (oauthState.ts); неподписанный или
  // просроченный state -- на настройки.
  let verified: ReturnType<typeof verifyOAuthState> = null
  try {
    verified = state ? verifyOAuthState(state) : null
  } catch (e: any) {
    console.error('ai-agent Instagram OAuth callback: state check failed:', e.message)
  }
  // Адрес мастера собираем сами: из state берётся только значение из списка.
  const setupUrl = (agentId: string, flag: string) =>
    `${appUrl}/ai-agent/setup?agent=${encodeURIComponent(agentId)}&step=4${verified?.returnTo === 'setup-salon' ? '&template=salon' : ''}&${flag}=1`
  const errorUrl = verified?.returnTo && verified.agentId
    ? setupUrl(verified.agentId, 'instagram_error')
    : `${appUrl}/ai-agent/settings?instagram_error=1`
  if (oauthError || !code || !verified) {
    return NextResponse.redirect(errorUrl)
  }
  try {

    const appId = process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID
    const appSecret = process.env.INSTAGRAM_APP_SECRET
    const redirectUri = `${appUrl}/api/ai-agent/instagram/callback`
    if (!appId || !appSecret) {
      return NextResponse.redirect(errorUrl)
    }

    const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code,
      }),
    })
    const tokenData = await tokenRes.json()
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_message || 'short-lived token exchange failed')
    }

    const longLivedRes = await fetch(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${appSecret}&access_token=${tokenData.access_token}`)
    const longLivedData = await longLivedRes.json()
    if (!longLivedRes.ok || !longLivedData.access_token) {
      throw new Error('long-lived token exchange failed')
    }

    const meRes = await fetch(`https://graph.instagram.com/v21.0/me?fields=user_id,username&access_token=${longLivedData.access_token}`)
    const meData = await meRes.json()
    if (!meRes.ok || !meData.user_id) {
      throw new Error('failed to identify the connected Instagram account')
    }

    // Without this per-account subscription Meta silently delivers NO
    // webhooks for the account, even with the app-level instagram topic
    // subscribed -- confirmed live 2026-08-16 (alikhan_abil had to be
    // subscribed manually before any comment event arrived). Required, not
    // best-effort: an unsubscribed connection looks connected but the agent
    // never hears anything.
    // messaging_postbacks (нажатия «готовых вопросов») добавляется только когда
    // основатель выставил IG_SUBSCRIBE_POSTBACKS=1 (после того как поле включено
    // и на уровне приложения Meta). Без переменной подписка прежняя.
    // Запрос ЗАМЕНЯЕТ весь список полей, поэтому прежние поля перечислены.
    const subscribedFields = process.env.IG_SUBSCRIBE_POSTBACKS === '1' ? 'comments,messages,messaging_postbacks' : 'comments,messages'
    const subRes = await fetch(`https://graph.instagram.com/v21.0/me/subscribed_apps?subscribed_fields=${subscribedFields}&access_token=${encodeURIComponent(longLivedData.access_token)}`, { method: 'POST' })
    const subData = await subRes.json()
    if (!subRes.ok || !subData.success) {
      throw new Error(subData.error?.message || 'failed to subscribe the account to webhooks')
    }

    // Instagram returns the permissions it actually granted alongside the
    // short-lived token, and they are not always the ones we asked for: a
    // scope the app does not hold can be dropped silently, leaving a
    // connection that looks complete but never receives those events. On
    // 07.09 comments stopped arriving with the consent screen showing all
    // three permissions and the subscription call succeeding, which leaves
    // this as the only unverified link in the chain. Permission names are not
    // secrets, and this is the connection's own owner acting.
    console.log(
      'ai-agent Instagram connected:', meData.username,
      '| granted:', tokenData.permissions ?? '(not reported)',
      '| subscribed_fields:', subscribedFields,
    )

    // Multi-agent (2026-08-20): the signed state carries the target agent id
    // (see connect/route.ts). Always scoped by user_id too -- the signature
    // proves we issued the state, the user_id filter proves the agent is
    // actually theirs. A legacy state without agentId (issued pre-deploy,
    // 10-min TTL) falls back to the user's most recent agent, which is
    // exactly the old single-agent behavior.
    const agentQuery = supabase.from('ai_agents').select('id').eq('user_id', verified.userId)
    const { data: agent } = verified.agentId
      ? await agentQuery.eq('id', verified.agentId).maybeSingle()
      : await agentQuery.order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!agent) throw new Error('no agent found for this user -- settings must be saved before connecting a channel')

    const encryptedToken = encryptAtRest(longLivedData.access_token, getKey())
    const { error: upsertError } = await supabase.from('ai_agent_channel_connections').upsert({
      agent_id: agent.id,
      channel: 'instagram',
      external_account_id: String(meData.user_id),
      external_account_name: meData.username || null,
      access_token_enc: encryptedToken,
      status: 'active',
      // Meta reports the lifetime and this used to be discarded, so nothing
      // knew when a customer's agent would fall silent. A long-lived token
      // lasts 60 days and cannot be refreshed at all once that passes, so the
      // rotation cron needs the deadline to work against. Falls back to 60
      // days when Meta omits expires_in.
      token_expires_at: new Date(
        Date.now() + (Number(longLivedData.expires_in) || 60 * 24 * 60 * 60) * 1000
      ).toISOString(),
      token_refreshed_at: new Date().toISOString(),
    }, { onConflict: 'channel,external_account_id' })
    if (upsertError) throw new Error(upsertError.message)

    // Уже включённый агент без launched_at получил канал -- он запущен (A4).
    await markLaunchedIfLive(supabase, agent.id)

    // Carry the agent id back so the settings page reopens the agent that
    // was just connected (not the default most-recent one). Из мастера --
    // обратно в мастер, на шаг 4 «Каналы»: там видно, что канал подключён, и
    // можно добавить ещё один (28.12.2026).
    if (verified.returnTo) return NextResponse.redirect(setupUrl(agent.id, 'instagram_connected'))
    return NextResponse.redirect(`${appUrl}/ai-agent/settings?agent=${agent.id}&instagram_connected=1`)
  } catch (e: any) {
    console.error('ai-agent Instagram OAuth callback failed:', e.message)
    return NextResponse.redirect(errorUrl)
  }
}

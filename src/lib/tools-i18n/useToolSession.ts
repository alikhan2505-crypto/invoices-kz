'use client'
import { useEffect, useState } from 'react'
import { mightHaveStoredSession } from '@/lib/hasStoredSession'
import { getActivePlan } from '@/lib/plan'
import { hasKaspiShopAccess, KASPI_SHOP_PROFILE_COLUMNS } from '@/lib/kaspiShop/access'

// Is the visitor of a free tool signed in (and, for the margin tool, do they
// have Kaspi Bot; for КП/АВР/накладная, do they have КП/АВР/накладные in the
// cabinet, i.e. Pro)? Starts as "anonymous" on the server AND on the first
// client render -- the tools are statically rendered for search engines, so
// anything else would be a hydration mismatch -- and switches after mount.
// Reads only the locally stored session (supabase.auth.getSession(), no
// network), and loads supabase-js at all only when this browser has a stored
// session -- anonymous visitors (nearly all search traffic) never download it.
// A stale token just means the cabinet page's own guard sends the
// person to /login, which now handles that.
export interface ToolSession {
  signedIn: boolean
  kaspiShopAccess: boolean
  /** КП, АВР и накладные в кабинете (Про или админ). false, пока не спросили. */
  docAccess: boolean
}

// trial_docs нужен getActivePlan для canKpAvrNakl: без него пробный «с документами»
// (пришёл из инструмента КП/АВР/накладной) видел предложение пакета за 990 ₸ на то,
// что у него уже есть. Колонку читает и сам пользователь (RLS + грант на чтение).
export const TOOL_SESSION_PROFILE_COLUMNS = `${KASPI_SHOP_PROFILE_COLUMNS}, trial_docs`

/** Доступ к Kaspi Bot и к КП/АВР/накладным по строке профиля; нет строки — нет доступа. */
export function toolAccessFromProfile(profile: unknown): { kaspi: boolean; docs: boolean } {
  if (!profile) return { kaspi: false, docs: false }
  return { kaspi: hasKaspiShopAccess(profile), docs: getActivePlan(profile).canKpAvrNakl }
}

export function useToolSession({ withKaspiAccess = false, withDocAccess = false }: { withKaspiAccess?: boolean; withDocAccess?: boolean } = {}): ToolSession {
  const [state, setState] = useState<ToolSession>({ signedIn: false, kaspiShopAccess: false, docAccess: false })

  useEffect(() => {
    let cancelled = false
    if (!mightHaveStoredSession()) return
    ;(async () => {
      try {
        const { supabase } = await import('@/lib/supabase')
        const { data: { session } } = await supabase.auth.getSession()
        if (cancelled || !session) return
        if (!withKaspiAccess && !withDocAccess) { setState({ signedIn: true, kaspiShopAccess: false, docAccess: false }); return }
        // The signed-in state is published only once access is known, so the
        // margin card never shows a Kaspi Bot link that is about to change
        // (an early click of a Pro user would have gone to the landing), and
        // the limit block of КП/АВР/накладной never flashes «Подключить Про»
        // at someone who already has it.
        // Own row only -- RLS allows it. Any failure means access=false, i.e.
        // the Kaspi Bot landing / the upgrade page rather than a cabinet that
        // would bounce them (a Pro user who lands on /upgrade sees «Текущий»).
        let kaspi = false
        let docs = false
        try {
          const { data, error } = await supabase
            .from('profiles')
            .select(TOOL_SESSION_PROFILE_COLUMNS)
            .eq('id', session.user.id)
            .maybeSingle()
          if (!error && data) ({ kaspi, docs } = toolAccessFromProfile(data))
        } catch {
          kaspi = false
          docs = false
        }
        if (!cancelled) setState({ signedIn: true, kaspiShopAccess: withKaspiAccess && kaspi, docAccess: withDocAccess && docs })
      } catch {
        // stay anonymous
      }
    })()
    return () => { cancelled = true }
  }, [withKaspiAccess, withDocAccess])

  return state
}

import { NextRequest, NextResponse } from 'next/server'
import { serviceDb, userIdFromRequest } from '@/lib/salonSelfServe/server'
import { canUseSetupWizard, isDraftAgent } from '@/lib/aiAgent/setupWizard'
import { findOwnSalon } from '@/lib/salonSelfServe/service'
import { computeJourney, loadJourneyFacts, NO_SALON_FACTS } from '@/lib/salonSelfServe/journey'

// Шаги «Пути салона» для страницы /salon: считаются по данным владельца.
export async function GET(req: NextRequest) {
  const userId = await userIdFromRequest(req)
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const db = serviceDb()
  try {
    const site = await findOwnSalon(db, userId)
    const facts = site ? await loadJourneyFacts(db, site, userId) : NO_SALON_FACTS
    if (site && facts.hasAgent) {
      // Мастер агента связывает салон уже с черновиком: пока агент не запущен, шаг не «готово».
      const { data, error } = await db.from('ai_agents').select('*').eq('user_id', userId).eq('salon_site_id', site.id)
      if (error) throw new Error(error.message)
      facts.hasAgent = ((data ?? []) as Record<string, unknown>[]).some((a) => !isDraftAgent(a))
    }
    // agentWizard: куда ведёт «Подключить агента» (мастер открыт не всем, решает сервер).
    return NextResponse.json({ steps: computeJourney(facts), agentWizard: await canUseSetupWizard(db, userId) })
  } catch (e) {
    console.error('api/salon/journey failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}

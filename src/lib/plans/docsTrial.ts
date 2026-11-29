// Пробный период с КП, АВР и накладными (29.11.2026, решение основателя): тем, кто пришёл
// из бесплатного инструмента одного из этих документов. Остальным пробный остаётся
// «Базовым» без них. Флаг в базе — profiles.trial_docs (ставит /api/onboarding/grant
// вместе с первым пробным), читает getActivePlan.
//
// Как /auth/callback узнаёт, что человек «из документов»: первое касание этого браузера —
// инструмент КП/АВР/накладной, ИЛИ он только что нажал кнопку в блоке лимита такого
// инструмента (метка в localStorage на 30 минут: блок лимита обещает 7 дней документов,
// и обещание не должно зависеть от того, с какого инструмента человек зашёл впервые).

export const DOCS_TRIAL_TOOLS = ['kp', 'avr', 'nakladnaya'] as const
export const DOCS_TRIAL_INTENT_KEY = 'invoices.docsTrialIntent'
export const DOCS_TRIAL_INTENT_TTL_MS = 30 * 60_000

export function isDocsTrialTool(tool: unknown): boolean {
  return typeof tool === 'string' && (DOCS_TRIAL_TOOLS as readonly string[]).includes(tool)
}

export function markDocsTrialIntent(now = Date.now()): void {
  try { window.localStorage.setItem(DOCS_TRIAL_INTENT_KEY, String(now)) } catch { /* приватный режим: остаётся первое касание */ }
}

/** Метка свежая (не старше 30 минут). Читается один раз: после проверки удаляется. */
export function consumeDocsTrialIntent(now = Date.now()): boolean {
  try {
    const raw = window.localStorage.getItem(DOCS_TRIAL_INTENT_KEY)
    if (raw === null) return false
    window.localStorage.removeItem(DOCS_TRIAL_INTENT_KEY)
    const at = Number(raw)
    return Number.isFinite(at) && now - at >= 0 && now - at <= DOCS_TRIAL_INTENT_TTL_MS
  } catch {
    return false
  }
}

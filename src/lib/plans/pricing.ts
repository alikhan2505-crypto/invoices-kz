// Single source of truth for plan prices. Amounts must ONLY ever be computed
// here, server-side -- never accepted from the client (a client-supplied
// amount would let anyone activate Pro for 1 tenge). Annual prices are
// "10 months for the price of 12" (~2 months free), not a separate discount
// mechanism -- see docs/superpowers/specs/2026-08-30-pricing-section-annual-billing-design.md.
export const PLAN_PRICES = {
  basic: { monthly: 2990, annual: 29900 },
  pro: { monthly: 5990, annual: 59900 },
} as const

export type PlanKey = keyof typeof PLAN_PRICES
export type BillingPeriod = 'monthly' | 'annual'

export function getPlanAmount(plan: PlanKey, period: BillingPeriod): number {
  return PLAN_PRICES[plan][period]
}

// Разовый пакет документов без подписки (решение основателя 29.11.2026): 10 КП, АВР или
// накладных в бесплатных инструментах сверх 3 бесплатных в квартал, 90 дней с покупки.
// Оплачивается строкой payment_requests с plan = DOC_PACK.key; цена — только отсюда.
export const DOC_PACK = { key: 'docs10', count: 10, price: 990, days: 90 } as const

export function isDocPackPlan(plan: unknown): plan is typeof DOC_PACK.key {
  return plan === DOC_PACK.key
}

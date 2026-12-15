// src/lib/crm/posting/templates.ts
// Шаблоны проводок v1: данные, а не код (план 2026-11-29-crm-stage-1a, раздел 2.5).
// Правила применяются к КАЖДОЙ строке документа в порядке массива. id правила попадает в
// crm_gl_entries.template_rule_id и показывается в расшифровке ОСВ («объяснение цифры»),
// поэтому смысл существующего id менять нельзя: новая схема = новая версия набора.
//
// Схема НДС с реализации (Дт 1210 Кт 3130 отдельной проводкой) до сверки с демо-базой
// 1С:Бухгалтерии для Казахстана помечена в спецификации «проверить».
// kk-подписи ждут вычитки основателя.

import type { Lang, PostingRule, RuleAccountSource, RuleSide, TemplateSet } from '../types'

export const TEMPLATE_SET_VERSION = 'crm-v1-2026-11' as const

const fixed = (code: string): RuleAccountSource => ({ kind: 'fixed', code })

function side(account: RuleAccountSource, analytics: Partial<Omit<RuleSide, 'account'>> = {}): RuleSide {
  return { account, counterparty: null, item: false, warehouse: false, ...analytics }
}

const RULES: readonly PostingRule[] = [
  {
    id: 'opening_balance.v1.stock',
    docType: 'opening_balance',
    when: ['itemLine'],
    dr: side({ kind: 'itemStock' }, { item: true, warehouse: true }),
    cr: side(fixed('0000')),
    amount: 'lineAmount',
    qty: 'lineQty',
    label: {
      ru: 'Ввод остатков v1: запасы',
      kk: 'Қалдықтарды енгізу v1: қорлар',
      en: 'Opening balances v1: stock',
    },
    content: 'Ввод начальных остатков: запасы',
  },
  {
    id: 'opening_balance.v1.account_dr',
    docType: 'opening_balance',
    when: ['accountLineDr'],
    dr: side({ kind: 'lineAccount' }, { counterparty: 'line' }),
    cr: side(fixed('0000')),
    amount: 'lineAmount',
    qty: 'none',
    label: {
      ru: 'Ввод остатков v1: дебетовое сальдо счёта',
      kk: 'Қалдықтарды енгізу v1: шоттың дебеттік сальдосы',
      en: 'Opening balances v1: account debit balance',
    },
    content: 'Ввод начальных остатков: дебетовое сальдо',
  },
  {
    id: 'opening_balance.v1.account_cr',
    docType: 'opening_balance',
    when: ['accountLineCr'],
    dr: side(fixed('0000')),
    cr: side({ kind: 'lineAccount' }, { counterparty: 'line' }),
    amount: 'lineAmount',
    qty: 'none',
    label: {
      ru: 'Ввод остатков v1: кредитовое сальдо счёта',
      kk: 'Қалдықтарды енгізу v1: шоттың кредиттік сальдосы',
      en: 'Opening balances v1: account credit balance',
    },
    content: 'Ввод начальных остатков: кредитовое сальдо',
  },
  {
    id: 'receipt.v1.goods_net',
    docType: 'receipt',
    when: [],
    dr: side({ kind: 'itemStock' }, { item: true, warehouse: true }),
    cr: side(fixed('3310'), { counterparty: 'doc' }),
    amount: 'lineAmount',
    qty: 'lineQty',
    label: {
      ru: 'Поступление v1: стоимость без НДС',
      kk: 'Түсім v1: ҚҚС-сыз құны',
      en: 'Receipt v1: net cost',
    },
    content: 'Поступление запасов',
  },
  {
    id: 'receipt.v1.goods_vat',
    docType: 'receipt',
    when: ['vatPositive'],
    dr: side(fixed('1420')),
    cr: side(fixed('3310'), { counterparty: 'doc' }),
    amount: 'lineVat',
    qty: 'none',
    label: {
      ru: 'Поступление v1: НДС поставщика в 1420',
      kk: 'Түсім v1: жеткізушінің ҚҚС-ы 1420 шотына',
      en: 'Receipt v1: supplier VAT to 1420',
    },
    content: 'НДС по поступлению',
  },
  {
    id: 'sale.v1.revenue_net',
    docType: 'sale',
    when: ['amountPositive'],
    dr: side(fixed('1210'), { counterparty: 'doc' }),
    cr: side(fixed('6010')),
    amount: 'lineAmount',
    qty: 'none',
    label: {
      ru: 'Реализация v1: выручка без НДС',
      kk: 'Өткізу v1: ҚҚС-сыз түсім',
      en: 'Sale v1: net revenue',
    },
    content: 'Выручка от реализации',
  },
  {
    id: 'sale.v1.output_vat',
    docType: 'sale',
    when: ['vatPositive'],
    dr: side(fixed('1210'), { counterparty: 'doc' }),
    cr: side(fixed('3130')),
    amount: 'lineVat',
    qty: 'none',
    label: {
      ru: 'Реализация v1: НДС в 3130',
      kk: 'Өткізу v1: ҚҚС 3130 шотына',
      en: 'Sale v1: VAT to 3130',
    },
    content: 'НДС с реализации',
  },
  {
    id: 'sale.v1.cogs',
    docType: 'sale',
    // Услуга не списывается со склада: выручка проводится, себестоимости нет (12.2026, салон → CRM).
    when: ['stockLine'],
    dr: side(fixed('7010')),
    cr: side({ kind: 'itemStock' }, { item: true, warehouse: true }),
    amount: 'movingAverageCost',
    qty: 'lineQty',
    label: {
      ru: 'Реализация v1: себестоимость по скользящей средней',
      kk: 'Өткізу v1: жылжымалы орташа бойынша өзіндік құн',
      en: 'Sale v1: cost at moving average',
    },
    content: 'Себестоимость реализации',
  },
]

export const TEMPLATES_V1: TemplateSet = { version: TEMPLATE_SET_VERSION, rules: RULES }

/** Подпись правила для расшифровки; неизвестный id возвращается как есть. */
export function describeRule(ruleId: string, lang: Lang): string {
  return RULES.find((r) => r.id === ruleId)?.label[lang] ?? ruleId
}

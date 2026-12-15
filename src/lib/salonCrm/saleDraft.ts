// Визит клиента салона → заголовок и строка черновика реализации CRM (тип 'sale', вкладка услуг).
// Чистая функция: ни базы, ни сети. Организация плательщик НДС здесь не поддерживается: цена в
// салоне обычно с НДС, и разложить её на выручку и налог без бухгалтера нельзя.

export interface VisitForDraft {
  startsAt: string
  serviceName: string
  clientName: string | null
  clientPhone: string | null
  amount: string
  source: 'ai_draft' | 'manual'
  masterName: string | null
}

export interface SaleDraftPayload {
  header: {
    doc_type: 'sale'
    doc_date: string
    counterparty_id: string
    warehouse_id: null
    vat_mode: 'none'
    comment: string
  }
  lines: {
    line_no: 1
    tab: 'services'
    item_id: string
    qty: '1.000'
    price: string
    amount: string
    vat_rate_code: 'novat'
    vat_amount: '0.00'
  }[]
}

const AMOUNT_RE = /^(0|[1-9]\d{0,14})(\.\d{1,2})?$/

/** Сумма визита → 'NNN.NN'; null, если это не положительная сумма не более двух знаков. */
export function formatAmount(raw: unknown): string | null {
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim().replace(',', '.') : ''
  if (!AMOUNT_RE.test(s)) return null
  const n = Number(s)
  if (!(n > 0)) return null
  return n.toFixed(2)
}

export function visitComment(salonName: string, v: VisitForDraft): string {
  const date = new Date(new Date(v.startsAt).getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ')
  const parts = [`Салон «${salonName}»: ${v.serviceName}, визит ${date} (Алматы)`]
  if (v.masterName) parts.push(`мастер ${v.masterName}`)
  parts.push(v.source === 'ai_draft' ? 'запись принята ИИ-агентом, подготовлено ИИ-агентом' : 'запись внесена вручную')
  return parts.join('; ').slice(0, 500)
}

export function buildSaleDraft(
  salonName: string,
  v: VisitForDraft,
  ids: { counterpartyId: string; itemId: string },
): SaleDraftPayload {
  const amount = formatAmount(v.amount)
  if (amount === null) throw new Error('bad_amount')
  return {
    header: {
      doc_type: 'sale',
      doc_date: v.startsAt,
      counterparty_id: ids.counterpartyId,
      warehouse_id: null,
      vat_mode: 'none',
      comment: visitComment(salonName, v),
    },
    lines: [
      {
        line_no: 1,
        tab: 'services',
        item_id: ids.itemId,
        qty: '1.000',
        price: amount,
        amount,
        vat_rate_code: 'novat',
        vat_amount: '0.00',
      },
    ],
  }
}

import type { ToolFunnel } from '@/lib/toolEvents/funnel'

// Утренняя сводка основателю «воронка за вчера» (cron/funnel-daily, 09:00 по Алматы).
// Чистый построитель текста: числа приходят готовыми, чтобы формат проверялся без базы.
// Простой текст без разметки (sendFounderTelegram шлёт без parse_mode).

export interface DailyFunnelInput {
  label: string // «01.11 (вс)» — день, за который сводка
  funnel: ToolFunnel
  signups: number | null
  signupsPrev: number | null
  invoices: number | null
  binWatch: number | null
  igPosts: { kind: string; at: string }[] | null
  // Новых переписок в директе Instagram за день (07.11.2026: реклама ведёт в директ); undefined: блок не нужен.
  igDmChats?: number | null
  // Оплаты за день (19.12.2026: основатель узнал об оплатах случайно). null: не удалось прочитать; undefined: блок не нужен.
  payments?: DailyPayment[] | null
}

export interface DailyPayment {
  who: string // название компании или почта
  plan: string // код тарифа из payment_requests.plan или card_payments.plan
  amount: number
  via: 'kaspi' | 'card'
}

const PLAN_LABELS: Record<string, string> = { basic: 'Базовый', pro: 'Про', docs10: 'Пакет 10 документов' }
const money = (v: number) => `${Math.round(v).toLocaleString('ru-RU').replace(/ | /g, ' ')} ₸`

const n = (v: number | null) => (v === null ? 'н/д' : String(v))

export function buildDailyFunnelText(d: DailyFunnelInput): string {
  const f = d.funnel
  const t = f.totals
  const lines: string[] = []
  lines.push(`Сводка за ${d.label}`)
  lines.push('')
  lines.push(`Регистрации: ${n(d.signups)} (днём раньше ${n(d.signupsPrev)})`)
  lines.push(`Новых счетов у клиентов: ${n(d.invoices)}`)
  lines.push(`Слежений за БИН добавлено: ${n(d.binWatch)}`)
  if (d.payments !== undefined) {
    if (d.payments === null) lines.push('Оплаты: н/д')
    else if (d.payments.length === 0) lines.push('Оплаты: не было.')
    else {
      const sum = d.payments.reduce((s, p) => s + p.amount, 0)
      lines.push(`Оплаты: ${d.payments.length} на ${money(sum)}`)
      for (const p of d.payments) lines.push(`  ${p.who}: ${PLAN_LABELS[p.plan] ?? p.plan}, ${money(p.amount)} (${p.via === 'card' ? 'карта' : 'Kaspi'})`)
    }
  }
  lines.push('')

  if (t.visitors === 0 && t.docs === 0) {
    lines.push('Бесплатные инструменты: посетителей не было.')
  } else {
    lines.push(`Бесплатные инструменты: ${t.visitors} посетителей, документов ${t.docs}, нажали «зарегистрироваться» ${t.cta}.`)
    const active = f.tools.filter(x => x.visitors > 0 || x.docs > 0)
    for (const x of active) lines.push(`  ${x.tool}: ${x.visitors} пос., ${x.docs} док.`)
    const srcs = f.sources.filter(x => x.source).slice(0, 4)
    if (srcs.length) lines.push(`Откуда: ${srcs.map(s => `${s.source}${s.medium ? '/' + s.medium : ''} ${s.visitors}`).join(', ')}`)
  }
  lines.push('')

  const step = (e: string) => f.login.steps.find(s => s.event === e)?.visitors ?? 0
  const open = step('login_open')
  const repeat = f.login.repeat
  if (open === 0 && repeat.browsers === 0) {
    lines.push('Страница входа: никто не открывал.')
  } else {
    lines.push(`Страница входа: открыли ${open}, «получить ссылку» ${step('login_email_press')}, письмо ушло ${step('login_link_sent')}, Google ${step('login_google')}, Facebook ${step('login_facebook')}, WhatsApp ${step('login_whatsapp')}.`)
    if (repeat.browsers > 0) lines.push(`Не посчитано как людей: ${repeat.browsers} браузеров с 3+ открытиями за день (похоже на автоматику).`)
  }
  lines.push('')

  if (d.igPosts === null) lines.push('Instagram: н/д')
  else if (d.igPosts.length === 0) lines.push('Instagram: публикаций не было.')
  else lines.push(`Instagram: опубликовано: ${d.igPosts.map(p => `${p.kind} в ${p.at}`).join(', ')}.`)

  if (d.igDmChats !== undefined) {
    // Заходы с рекламы Meta считаем по метке источника meta (ссылки /go/ad-*); люди, написавшие просто «Счёт»,
    // получают обычную ссылку dm-*, поэтому рядом показываем и общее число новых диалогов.
    const ad = f.sources.filter(x => x.source === 'meta').reduce((s, x) => s + x.visitors, 0)
    lines.push('')
    lines.push(`Директ Instagram: новых переписок ${n(d.igDmChats)}; на сайт с рекламной ссылки ${ad} посетителей.`)
    lines.push('Расход и цена переписки: в Ads Manager (через API не виден), пришлите скриншот.')
  }

  return lines.join('\n')
}

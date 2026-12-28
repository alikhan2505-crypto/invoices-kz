// КНП и режим НДС, которые хранятся в самом счёте (invoices.knp, invoices.vat_type).
//
// Раньше КНП из формы нигде не сохранялся (PDF по ссылке клиента всегда был с 849),
// а НДС старых счетов пересчитывался по ТЕКУЩЕМУ режиму профиля: сменил режим —
// и выпущенные счета «менялись задним числом». Теперь значения пишутся в счёт при
// создании. У старых счетов колонки пустые: для них остаётся прежнее поведение
// (КНП 849, НДС по профилю).
//
// КНП в новых счетах (решение основателя 28.12.2026). Кода 849 в действующей таблице
// кодов назначения платежей нет, 119 там «прочие безвозмездные переводы денег»
// (помощь, гранты, дары), к оплате по счёту он не относится. Поэтому оба кода больше
// не предлагаются и не подставляются в новые счета; уже выставленные счета печатаются
// как были. Товары 710; услуги: выбор из списка ниже, по умолчанию 890 «прочие
// платежи по разделу 8» с подсказкой «проверьте код»; товары и услуги в одном
// счёте: код выбирает человек.
//
// Сверка 28.12.2026 с Правилами применения кодов секторов экономики и назначения
// платежей (постановление Правления НБ РК от 31.08.2016 № 203, рег. № 14365),
// приложение 2 «Детализированная таблица кодов назначения платежей»:
//   - редакция постановления от 27.08.2022 № 74 (рег. № 29475, действует с 01.01.2023):
//     коды 710, 821, 822, 851, 852, 854, 855, 858, 859, 861, 862, 869, 872, 890 есть,
//     названия как в COMMON_KNP (schetObrazec.ts); 849 нет (в группе 840 только
//     841-844); 119 «Прочие безвозмездные переводы денег». Текст: https://adilet.zan.kz/rus/docs/V2200029475
//     (сам «Әділет» отдаёт страницу только скриптом, прочитан тот же текст на зеркале
//     zakon.uchet.kz/rus/docs/V2200029475);
//   - постановление от 03.07.2026 № 81 (последние изменения, nationalbank.kz/file/download/131218):
//     в приложении 2 меняет 113, 114, 196-199, 211, 213, 221, 223, 332, 334, 344 и
//     расшифровку 851 (название «Платежи за компьютерные услуги» прежнее); коды из
//     списка ниже не исключает, 849 не вводит.
// Сводная редакция на adilet.zan.kz/rus/docs/V1600014365 автоматически не читается:
// перед следующей сверкой открыть её в браузере.

export type VatType = 'no_vat' | 'vat_0' | 'vat_16'

/** КНП, с которым печатаются старые счета без сохранённого кода (до 02.11.2026). Только для них. */
export const DEFAULT_KNP = '849'

/** Товары: «Платежи за товары». */
export const KNP_GOODS = '710'
/** Услуги по умолчанию: «Прочие платежи по разделу 8»; человеку подсказываем проверить код. */
export const KNP_SERVICES_DEFAULT = '890'
/** Коды, которые больше не предлагаются и не подставляются в новые счета. */
export const RETIRED_KNP: readonly string[] = ['849', '119']

/** Коды для выбора в новом счёте, в порядке списка. Совпадает с COMMON_KNP гайда (тест сверяет). */
export const KNP_CHOICES: readonly string[] = [
  '710', '821', '822', '851', '852', '854', '855', '858', '859', '861', '862', '869', '872', '890',
]

const VAT_TYPES: ReadonlyArray<string> = ['no_vat', 'vat_0', 'vat_16']

export function isVatType(v: unknown): v is VatType {
  return typeof v === 'string' && VAT_TYPES.includes(v)
}

/** Режим НДС счёта: свой, если записан, иначе режим профиля продавца, иначе без НДС. */
export function resolveInvoiceVatType(
  invoice: { vat_type?: string | null } | null | undefined,
  profile: { vat_type?: string | null } | null | undefined,
): VatType {
  if (isVatType(invoice?.vat_type)) return invoice.vat_type
  if (isVatType(profile?.vat_type)) return profile.vat_type
  return 'no_vat'
}

/** КНП уже выставленного счёта для показа и печати: свой, если это три цифры, иначе 849, как печатались старые счета. */
export function resolveInvoiceKnp(invoice: { knp?: string | null } | null | undefined): string {
  const k = invoice?.knp
  return typeof k === 'string' && /^\d{3}$/.test(k) ? k : DEFAULT_KNP
}

export function isRetiredKnp(code: unknown): boolean {
  return typeof code === 'string' && RETIRED_KNP.includes(code)
}

/** Код из списка выбора нового счёта. */
export function isOfferedKnp(code: unknown): code is string {
  return typeof code === 'string' && KNP_CHOICES.includes(code)
}

type KnpLine = { name?: unknown; price?: unknown; type?: unknown }

/**
 * Код по позициям счёта: только товары 710, только услуги 890, товары и услуги
 * вместе null (код выбирает человек). Пустая стартовая строка формы не считается.
 * Позиция без типа считается услугой, как и в самой форме.
 */
export function suggestKnp(lines: readonly KnpLine[] | null | undefined): string | null {
  const all = Array.isArray(lines) ? lines : []
  const filled = all.filter(l => (typeof l?.name === 'string' && l.name.trim() !== '') || Number(l?.price) > 0)
  const used = filled.length > 0 ? filled : all
  if (used.length === 0) return KNP_SERVICES_DEFAULT
  const goods = used.filter(l => l?.type === 'product').length
  if (goods === used.length) return KNP_GOODS
  if (goods === 0) return KNP_SERVICES_DEFAULT
  return null
}

/**
 * КНП для счёта, который создаётся без человека (копия, повтор по расписанию, счёт
 * из чата, оптовая заявка): свой код, если он трёхзначный и не 849/119, иначе код по
 * позициям; товары и услуги вместе дают 890 (спросить некого).
 */
export function knpForNewInvoice(knp: unknown, lines: readonly KnpLine[] | null | undefined): string {
  if (typeof knp === 'string' && /^\d{3}$/.test(knp) && !isRetiredKnp(knp)) return knp
  return suggestKnp(lines) ?? KNP_SERVICES_DEFAULT
}

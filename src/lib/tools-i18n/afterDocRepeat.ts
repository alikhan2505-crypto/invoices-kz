import { DOC_PACK } from '@/lib/plans/pricing'
import { getActivePlan } from '@/lib/plan'
import { ruPlural } from '@/lib/invoiceLimit'
import { DOC_QUOTA_DEFAULT_LIMIT } from './docQuota'
import type { ToolLang } from './index'

// Г1 воронки «инструмент → регистрация» (задание маркетинга 23.12.2026, решение
// основателя 23.12): гостю, который уже делал документ в ДРУГОЙ день, карточка после
// документа говорит о том, чего у него правда нет: лимит 3 в квартал и пакет. Прежняя
// выгода «не вводите реквизиты заново» ему ничего не давала: инструмент и так
// подставляет реквизиты из браузера. Повторность решает сервер по id браузера
// (/api/tools/repeat-visitor). Нажатия пишутся отдельной меткой after_doc_repeat.
//
// Выключено до слова основателя. Предпросмотр: ?after_doc=repeat на странице инструмента
// показывает карточку сразу, без документа (квота не тратится).
export { AFTER_DOC_REPEAT_ON } from './afterDocRepeatGate'
export const AFTER_DOC_REPEAT_PARAM = 'after_doc'

export type RepeatDocTool = 'avr' | 'kp' | 'nakladnaya' | 'schet'

export interface AfterDocRepeatCopy { title: string; body: string; button: string }

export function isAfterDocRepeatPreview(search: string): boolean {
  try { return new URLSearchParams(search).get(AFTER_DOC_REPEAT_PARAM) === 'repeat' } catch { return false }
}

/** Текст для повторного гостя; null — для этого языка не показываем (kk и en ждут вычитки). */
export function afterDocRepeatCopy(lang: ToolLang, tool: RepeatDocTool): AfterDocRepeatCopy | null {
  if (lang !== 'ru') return null
  const limit = DOC_QUOTA_DEFAULT_LIMIT
  const save = 'Реквизиты из этого документа сохранятся в кабинете одним нажатием.'
  if (tool === 'schet') {
    // Пакет на счета не действует (docCredits.ts: только КП, акт, накладная), зато счета
    // в кабинете есть на бесплатном тарифе.
    const free = getActivePlan(null).invoiceLimit ?? 0
    return {
      title: 'Вы снова здесь',
      body: `Бесплатно ${limit} ${ruPlural(limit, 'счёт', 'счёта', 'счетов')} в квартал на этой странице. В кабинете ещё ${free} ${ruPlural(free, 'счёт', 'счёта', 'счетов')} в месяц бесплатно. ${save}`,
      button: 'Войти и сохранить реквизиты',
    }
  }
  return {
    title: 'Вы снова здесь',
    body: `Бесплатно ${limit} ${ruPlural(limit, 'документ', 'документа', 'документов')} каждого вида в квартал. После входа можно взять пакет: ${DOC_PACK.count} ${ruPlural(DOC_PACK.count, 'документ', 'документа', 'документов')} за ${DOC_PACK.price} ₸ на ${DOC_PACK.days} ${ruPlural(DOC_PACK.days, 'день', 'дня', 'дней')}. ${save}`,
    button: 'Войти и сохранить реквизиты',
  }
}

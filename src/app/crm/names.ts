// Названия счетов и единиц на языке интерфейса: в базе они лежат на трёх языках.

import type { CrmAccount, CrmUnit } from '@/lib/crm/client/types'
import type { Lang } from '@/lib/crm/types'

type Named = Pick<CrmAccount, 'nameRu' | 'nameKk' | 'nameEn'>

const byLang = (x: Named, lang: Lang) => (lang === 'kk' ? x.nameKk : lang === 'en' ? x.nameEn : x.nameRu)

export function accountName(account: Named, lang: Lang): string {
  return byLang(account, lang)
}

export function unitName(unit: Pick<CrmUnit, 'nameRu' | 'nameKk' | 'nameEn'>, lang: Lang): string {
  return byLang(unit, lang)
}

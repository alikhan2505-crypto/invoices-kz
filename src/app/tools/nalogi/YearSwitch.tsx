'use client'
import { useState, useSyncExternalStore } from 'react'
import { NORMS_YEARS, parseNormsYear, previousYearHint, type NormsYear } from '@/lib/kzNorms'
import type { ToolLang } from '@/lib/tools-i18n'

// Выбор года расчёта, общий для /tools/nalogi и /tools/zarplata (30.12.2026): в
// январе и феврале 2027 ещё считают период 2026 года. Годы и числа берутся из
// kzNorms, здесь их нет.

/** kk вычитан основателем 30.12.2026. */
const TEXT: Record<ToolLang, { label: string; hint: (previous: NormsYear) => string }> = {
  ru: { label: 'Год расчёта', hint: y => `Считаете за ${y} год? Выберите ${y}, даже если платите в ${y + 1}` },
  kk: { label: 'Есептеу жылы', hint: y => `${y} жылға есептеп жатырсыз ба? ${y + 1} жылы төлесеңіз де, ${y} жылды таңдаңыз.` },
  en: { label: 'Tax year', hint: y => `Calculating for ${y}? Choose ${y}, even if you pay in ${y + 1}` },
}

const noSubscribe = () => () => {}
const yearInUrl = () => parseNormsYear(new URLSearchParams(window.location.search).get('year'))
const noYear = () => null

/**
 * Выбранный год: нажатая кнопка, иначе ?year= из адреса, иначе год страницы.
 * Адрес читается через useSyncExternalStore с пустым серверным снимком: страница
 * остаётся статической, а первый кадр в браузере совпадает с HTML сервера.
 * useSearchParams тут увёл бы калькулятор из статического HTML.
 */
export function useCalcYear(pageYear: NormsYear): [NormsYear, (year: NormsYear) => void] {
  const urlYear = useSyncExternalStore(noSubscribe, yearInUrl, noYear)
  const [picked, setPicked] = useState<NormsYear | null>(null)
  const pick = (year: NormsYear) => {
    setPicked(year)
    // Выбор остаётся в адресе: переживает обновление страницы и «Назад», его можно отправить ссылкой.
    const url = new URL(window.location.href)
    url.searchParams.set('year', String(year))
    window.history.replaceState(null, '', url)
  }
  return [picked ?? urlYear ?? pageYear, pick]
}

/** `now`: время сборки страницы на сервере (мс), чтобы подсказка не разошлась при гидратации. */
export default function YearSwitch({ lang, year, now, onPick }: {
  lang: ToolLang
  year: NormsYear
  now: number
  onPick: (year: NormsYear) => void
}) {
  const t = TEXT[lang]
  const previous = previousYearHint(year, new Date(now))
  return (
    <div data-year-switch="" className="mb-5">
      <div role="group" aria-labelledby="calc-year-label" aria-describedby={previous ? 'calc-year-hint' : undefined}
        className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span id="calc-year-label" className="text-sm font-semibold" style={{ color: 'var(--nav-text-primary)' }}>{t.label}</span>
        <div className="flex gap-2">
          {NORMS_YEARS.map(y => {
            const active = y === year
            return (
              <button key={y} type="button" aria-pressed={active} onClick={() => onPick(y)}
                className="min-h-[44px] min-w-[88px] rounded-xl px-4 text-base font-semibold tabular-nums outline-none focus-visible:outline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--nav-accent)]"
                style={{
                  background: active ? 'var(--nav-accent)' : 'var(--nav-surface-glass)',
                  color: active ? 'var(--nav-accent-ink)' : 'var(--nav-text-primary)',
                  border: `1px solid ${active ? 'var(--nav-accent)' : 'var(--nav-border)'}`,
                  touchAction: 'manipulation',
                }}>
                {y}
              </button>
            )
          })}
        </div>
      </div>
      {previous && (
        <p id="calc-year-hint" className="mt-2 text-[13px]" style={{ color: 'var(--nav-text-secondary)' }}>{t.hint(previous)}</p>
      )}
    </div>
  )
}

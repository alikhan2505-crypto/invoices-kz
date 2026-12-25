'use client'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { NEW_YEAR_COPY, resolveNewYearPhase, toolsLangFromPath, type NewYearLang, type NewYearPhase } from '@/lib/seasonal/newYear'
import './newYear.css'

// Страницы статичные: сервер отдаёт фазу, посчитанную при сборке (initial),
// поэтому в сезон строка есть уже в HTML и ничего не сдвигается. После
// загрузки фаза пересчитывается по часам посетителя: 1 января «С наступающим»
// меняется на «С Новым годом», 8 января всё прячется, даже если сайт с тех
// пор не пересобирали; ?ny=1 показывает оформление до включения гейта.
export function useNewYearPhase(initial: NewYearPhase | null): NewYearPhase | null {
  const [phase, setPhase] = useState(initial)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- часы и адрес есть только в браузере
    setPhase(resolveNewYearPhase(new Date(), window.location.search))
  }, [])
  return phase
}

function Flake() {
  return (
    <svg className="ny-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none">
        <path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5" />
        <path d="M6.3 2.6 8 4.2l1.7-1.6M6.3 13.4 8 11.8l1.7 1.6" />
      </g>
    </svg>
  )
}

export function NewYearStrip({ phase, lang, variant }: { phase: NewYearPhase | null; lang: NewYearLang; variant: 'hub' | 'tools' }) {
  if (!phase) return null
  return (
    <div className={`ny-strip ny-strip-${variant}`} data-phase={phase}>
      <Flake />
      <span className="ny-text" lang={lang}>{NEW_YEAR_COPY[lang][phase]}</span>
      <Flake />
    </div>
  )
}

// Снежинки: позиции и скорости заданы формулой от номера, без Math.random,
// чтобы серверный и клиентский HTML совпадали. Слой лежит под контентом
// (z-index -1 внутри .prd-root с isolation), клики не ловит, при «уменьшить
// движение» не показывается вовсе (newYear.css).
const FLAKES = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 3 + ((i * 7) % 4),
  dur: 11 + ((i * 5) % 9),
  delay: -((i * 13) % 19),
  drift: ((i % 2 ? 1 : -1) * (10 + ((i * 3) % 18))),
}))

export function NewYearSnow({ phase }: { phase: NewYearPhase | null }) {
  if (!phase) return null
  return (
    <div className="ny-snow" aria-hidden="true">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            animationDuration: `${f.dur}s`,
            animationDelay: `${f.delay}s`,
            ['--ny-drift' as string]: `${f.drift}px`,
          }}
        />
      ))}
    </div>
  )
}

/** Строка для всех /tools: язык берём из адреса (/tools/kk/..., /tools/en/...). */
export function ToolsNewYearStrip({ initial }: { initial: NewYearPhase | null }) {
  const phase = useNewYearPhase(initial)
  const pathname = usePathname()
  return <NewYearStrip phase={phase} lang={toolsLangFromPath(pathname)} variant="tools" />
}

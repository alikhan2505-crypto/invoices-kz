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

// Гирлянда из лампочек вместо Деда Мороза (правка основателя 25.12: рисунок
// саней выглядел «как из старой игры», образец: гирлянда в шапке
// documentolog). Провод провисает дугами по 160 px, на каждой дуге четыре
// лампочки разных цветов; каждая лампочка мерцает своим ореолом и ярким
// центром, по цветам со сдвигом, поэтому огоньки «бегут». Двигается только
// opacity. Всё считается формулой от номера (без Math.random), чтобы
// серверный и клиентский HTML совпадали. Ширина 2400 px с запасом на любой
// экран, лишнее обрезает контейнер.
const BULB_COLORS = [
  { id: 'r', c: '#ff3b3b', hi: '#ffb0a8', lo: '#c4161c' },
  { id: 'g', c: '#ffc233', hi: '#fff0b8', lo: '#d98a00' },
  { id: 'e', c: '#2fd475', hi: '#b9f7d1', lo: '#119647' },
  { id: 'b', c: '#3d8bff', hi: '#bcd8ff', lo: '#1b56c9' },
  { id: 'p', c: '#ff5cc8', hi: '#ffc4ec', lo: '#c81e8f' },
]
const G_SPAN = 160
const G_SAG = 9
const G_TOP = 3
const G_WIDTH = 2400
const G_TILT = [-16, 9, -9, 16]
const G_WIRE = Array.from({ length: G_WIDTH / G_SPAN }, (_, i) => {
  const x = i * G_SPAN
  return `Q${x + G_SPAN / 2} ${G_TOP + 2 * G_SAG} ${x + G_SPAN} ${G_TOP}`
}).join(' ')
const G_BULBS = Array.from({ length: (G_WIDTH / G_SPAN) * 4 }, (_, i) => {
  const u = ((i % 4) + 0.5) / 4
  const x = Math.floor(i / 4) * G_SPAN + u * G_SPAN
  const y = G_TOP + 4 * G_SAG * u * (1 - u)
  const color = BULB_COLORS[i % BULB_COLORS.length]
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    tilt: G_TILT[i % 4],
    color,
    delay: -(((i % BULB_COLORS.length) * 0.7 + (i % 3) * 0.23) % 3.5).toFixed(2),
  }
})

export function NewYearGarland({ className = '' }: { className?: string }) {
  return (
    <div className={`ny-garland ${className}`} aria-hidden="true">
      <svg width={G_WIDTH} height="50" viewBox={`0 0 ${G_WIDTH} 50`}>
        <defs>
          {BULB_COLORS.map((c) => (
            <linearGradient key={c.id} id={`ny-bulb-${c.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={c.hi} />
              <stop offset=".45" stopColor={c.c} />
              <stop offset="1" stopColor={c.lo} />
            </linearGradient>
          ))}
          {BULB_COLORS.map((c) => (
            <radialGradient key={c.id} id={`ny-glow-${c.id}`}>
              <stop offset="0" stopColor={c.c} stopOpacity=".75" />
              <stop offset=".45" stopColor={c.c} stopOpacity=".28" />
              <stop offset="1" stopColor={c.c} stopOpacity="0" />
            </radialGradient>
          ))}
        </defs>
        <path className="wire" d={`M0 ${G_TOP} ${G_WIRE}`} />
        <path className="wire w2" d={`M0 ${G_TOP} ${G_WIRE}`} transform="translate(0 1.1)" />
        {G_BULBS.map((b, i) => (
          <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.tilt}) scale(1.22)`}>
            <g className="lit" style={{ animationDelay: `${b.delay}s` }}>
              <circle cx="0" cy="12" r="12" fill={`url(#ny-glow-${b.color.id})`} />
            </g>
            <path className="stem" d="M0 -.5V2.5" />
            <rect x="-2.3" y="2" width="4.6" height="4.4" rx=".9" className="cap" />
            <path d="M-2.3 3.4h4.6" className="cap-line" />
            <path d="M-3.4 6.2C-4.4 9.4-4.1 13.2 0 17.4C4.1 13.2 4.4 9.4 3.4 6.2Z" fill={`url(#ny-bulb-${b.color.id})`} />
            <g className="lit" style={{ animationDelay: `${b.delay}s` }}>
              <ellipse cx="0" cy="11.2" rx="1.9" ry="3.4" fill="#fff" opacity=".85" />
            </g>
            <ellipse cx="-1.5" cy="9" rx=".75" ry="1.9" fill="#fff" opacity=".7" />
          </g>
        ))}
      </svg>
    </div>
  )
}

// Колпак Деда Мороза на букве I логотипа (как в образце основателя).
export function NewYearHat() {
  return (
    <svg className="ny-hat" viewBox="0 0 40 34" aria-hidden="true">
      <defs>
        <linearGradient id="ny-hat-red" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff4a4a" />
          <stop offset="1" stopColor="#b3121b" />
        </linearGradient>
      </defs>
      <path d="M5 26C7 15 13 5 23 4c6-.5 10 3 12 9-3-2.5-6-3.4-8.5-2.4C23 12 22 18 23 26z" fill="url(#ny-hat-red)" />
      <path d="M23 4c6-.5 10 3 12 9-3-2.5-6-3.4-8.5-2.4-1.6-2.4-2.8-4.6-3.5-6.6z" fill="#000" opacity=".12" />
      <circle cx="35" cy="14.5" r="4.2" fill="#fff" />
      <circle cx="33.8" cy="13.3" r="1.6" fill="#eef1f7" />
      <rect x="2" y="23" width="25" height="8" rx="4" fill="#fff" />
      <path d="M5 27.5h19" stroke="#e3e7ef" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

export function NewYearStrip({ phase, lang, variant }: { phase: NewYearPhase | null; lang: NewYearLang; variant: 'hub' | 'tools' }) {
  if (!phase) return null
  return (
    <div className={`ny-strip ny-strip-${variant}`} data-phase={phase}>
      {variant === 'tools' && <NewYearGarland />}
      <span className="ny-text" lang={lang}>{NEW_YEAR_COPY[lang][phase]}</span>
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

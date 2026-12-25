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

// Дед Мороз на санях с лошадью под дугой с колокольчиком (просьба основателя
// 25.12: «живая картинка, как Дед Мороз скачет», вместо значков). Рисунок наш,
// SVG прямо в разметке: ни запросов, ни сторонних картинок. Ноги, сани и
// снежная пыль, голова лошади, колокольчик, рука с вожжами и глаза двигаются
// только CSS (transform и opacity); раз в 24 секунды сани проезжают через
// полосу и возвращаются на место. При «уменьшить движение» картинка стоит.
function Sleigh() {
  return (
    <svg className="ny-sl" viewBox="0 0 132 52" aria-hidden="true">
      <g className="puff"><circle cx="8" cy="46" r="2.2" fill="#fff"/></g>
      <g className="puff p2"><circle cx="10" cy="45" r="1.6" fill="#fff"/></g>
      <g className="puff p3"><circle cx="6" cy="47" r="1.3" fill="#fff"/></g>
      <g className="horse">
      <rect className="leg b" x="80" y="31" width="2.6" height="13" rx="1.2" fill="#6b3f26"/>
      <rect className="leg d1" x="97" y="31" width="2.6" height="13" rx="1.2" fill="#6b3f26"/>
      <path d="M78 27c-5 1-8 6-9 11 3-3 6-5 9-6z" fill="#3b2216"/>
      <ellipse cx="91" cy="29" rx="14" ry="6.6" fill="#8d5a3b"/>
      <path d="M100 25l7-11 6 3-6 12z" fill="#8d5a3b"/>
      <path d="M100.5 24.5l6.5-10.5 1.5.8c-2 4-4 7-6 11z" fill="#3b2216"/>
      <g className="head">
      <ellipse cx="113" cy="16.5" rx="6.6" ry="3.6" transform="rotate(22 113 16.5)" fill="#8d5a3b"/>
      <path d="M106 13.5l1-4.5 2.4 3.8z" fill="#6b3f26"/>
      <circle cx="112.2" cy="15" r="0.9" fill="#1b1b1b"/>
      </g>
      <rect className="leg" x="83.5" y="31" width="2.6" height="13" rx="1.2" fill="#8d5a3b"/>
      <rect className="leg b d1" x="100.5" y="31" width="2.6" height="13" rx="1.2" fill="#8d5a3b"/>
      <path d="M97 26c0-10 9-10 9 0" fill="none" stroke="#c62828" strokeWidth="2.2" strokeLinecap="round"/>
      <g className="bell">
      <path d="M100.2 18.8h2.6l.6 2.6h-3.8z" fill="#f2b134"/>
      <circle cx="101.5" cy="22" r=".7" fill="#b8860b"/>
      </g>
      <path d="M78 30h20" stroke="#5a2d1a" strokeWidth="1.6"/>
      </g>
      <g className="sled">
      <path d="M6 44h50c5 0 8-3 8-7" fill="none" stroke="#f2b134" strokeWidth="2" strokeLinecap="round"/>
      <path d="M14 44v-5M44 44v-5" stroke="#f2b134" strokeWidth="1.6"/>
      <path d="M52 36h28" stroke="#5a2d1a" strokeWidth="1.6" strokeLinecap="round"/>
      <path d="M12 26c-2-6 3-10 7-9 5 0 7 5 5 10z" fill="#2e7d32"/>
      <path d="M15 17.5l2-3 2 3" fill="none" stroke="#f2b134" strokeWidth="1.3"/>
      <path d="M26 33c0-9 3-15 9-15s9 6 9 15z" fill="#d32f2f"/>
      <path d="M34.4 18.6v14.4" stroke="#fff" strokeWidth="1.8"/>
      <circle cx="35" cy="14.2" r="4.6" fill="#f6c9a8"/>
      <path d="M30.4 15.8c0 6.6 2.6 9.4 4.6 9.4s4.6-2.8 4.6-9.4c-1.2.9-2.6 1.3-4.6 1.3s-3.4-.4-4.6-1.3z" fill="#fff"/>
      <path d="M32.6 16.4c1-.9 1.8-.9 2.4-.2.6-.7 1.4-.7 2.4.2-1 .8-1.8.9-2.4.4-.6.5-1.4.4-2.4-.4z" fill="#fff" stroke="#e6e6e6" strokeWidth=".3"/>
      <g className="eyes">
      <circle cx="33.4" cy="13.4" r=".6" fill="#2b1b14"/>
      <circle cx="36.8" cy="13.4" r=".6" fill="#2b1b14"/>
      </g>
      <circle cx="35.1" cy="15.1" r=".95" fill="#e8907c"/>
      <path d="M30.6 10c0-5 2-7.6 6-7.6 3.4 0 4.8 2.2 6 4.8l-1.4.6c-1-1.6-2-2.4-3.2-2.4z" fill="#d32f2f"/>
      <circle cx="42.3" cy="7.6" r="1.7" fill="#fff"/>
      <rect x="30" y="9" width="10.4" height="2.6" rx="1.3" fill="#fff"/>
      <g className="arm">
      <path d="M39 24c4 0 8-1 13-4" fill="none" stroke="#d32f2f" strokeWidth="3" strokeLinecap="round"/>
      <circle cx="52.5" cy="19.6" r="1.6" fill="#fff"/>
      </g>
      <path d="M53 19.6C70 14 86 18 100 23" fill="none" stroke="#5a2d1a" strokeWidth=".9"/>
      <path d="M8 26c3 0 5 3 5 7h38c3 0 5-2 5-5v10H12C9 38 8 34 8 26z" fill="#c62828"/>
      <path d="M13 36h43" stroke="#f2b134" strokeWidth="1.4"/>
      </g>
    </svg>
  )
}

export function NewYearStrip({ phase, lang, variant }: { phase: NewYearPhase | null; lang: NewYearLang; variant: 'hub' | 'tools' }) {
  if (!phase) return null
  return (
    <div className={`ny-strip ny-strip-${variant}`} data-phase={phase}>
      <Sleigh />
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

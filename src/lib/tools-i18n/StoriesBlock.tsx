'use client'

import { useEffect, useRef, useState } from 'react'
import type { StoryItem } from '@/lib/stories'

// «Финансовые истории» на /tools: один плеер YouTube прямо в блоке (решение основателя
// 29.12.2026: без плитки, без окна и без отдельной страницы). Показан самый новый ролик; когда
// роликов больше одного, под описанием появляется ряд обложек, и нажатие меняет ролик в этом
// же плеере. Тексты и адреса готовит сервер (storyItems), поэтому неопубликованный ролик не
// попадает даже в код страницы.
//
// Поверх плеера ничего не класть, autoplay не добавлять и скриптом его не запускать: иначе
// YouTube не засчитает просмотр.

interface Props {
  title: string
  text: string
  channel: { label: string; href: string }
  items: StoryItem[]
}

// Нет maxresdefault: YouTube отвечает серой заглушкой 120x90, и браузер считает её обычной
// картинкой (onError не срабатывает). Поэтому смотрим и на ширину.
const STUB_WIDTH = 120

function Cover({ src, fallback }: { src: string; fallback: string }) {
  const ref = useRef<HTMLImageElement>(null)
  const [failed, setFailed] = useState(false)
  const check = (img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth <= STUB_WIDTH) setFailed(true)
  }
  // Картинка могла загрузиться раньше, чем React подключил обработчики.
  useEffect(() => {
    const img = ref.current
    if (img?.complete && img.currentSrc) check(img)
  }, [])
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={failed ? fallback : src}
      alt=""
      loading="lazy"
      onLoad={e => check(e.currentTarget)}
      onError={() => setFailed(true)}
      className="block w-full h-full object-cover"
    />
  )
}

export default function StoriesBlock({ title, text, channel, items }: Props) {
  const [slug, setSlug] = useState(items[0]?.slug)
  const playerRef = useRef<HTMLDivElement>(null)
  const current = items.find(s => s.slug === slug) ?? items[0]
  if (!current) return null

  const choose = (next: string) => {
    setSlug(next)
    // На телефоне плеер к этому моменту может быть выше экрана.
    playerRef.current?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <section
      aria-labelledby="stories"
      className="-mx-4 sm:mx-0 mb-7 border-y sm:border sm:rounded-2xl overflow-hidden"
      style={{ background: 'var(--nav-surface-chrome)', borderColor: 'var(--nav-border-soft)' }}
    >
      <div className="px-4 pt-5 pb-4 sm:px-5">
        <h2 id="stories" className="text-xl lg:text-2xl font-bold mb-1.5" style={{ color: 'var(--nav-text-primary)' }}>
          {title}
        </h2>
        <p className="text-sm" style={{ color: 'var(--nav-text-secondary)' }}>{text}</p>
      </div>

      {/* На телефоне плеер во всю ширину экрана: YouTube просит высоту от 200 px. */}
      <div ref={playerRef} className="aspect-video bg-black">
        {/* key: другой ролик или язык это новый iframe, прежний удаляется вместе со звуком. */}
        <iframe
          key={current.embedUrl}
          src={current.embedUrl}
          title={current.title}
          allow="encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
          className="block w-full h-full border-0"
        />
      </div>

      <div className="px-4 pt-4 pb-2 sm:px-5">
        <h3 className="text-lg font-bold leading-snug text-balance" style={{ color: 'var(--nav-text-primary)' }}>
          {current.title}
        </h3>
        <p className="text-sm mt-1.5" style={{ color: 'var(--nav-text-secondary)' }}>{current.meta}</p>
        <p className="text-base leading-relaxed mt-2" style={{ color: 'var(--nav-text-primary)' }}>{current.text}</p>

        {items.length > 1 && (
          <ul aria-labelledby="stories" className="-mx-4 sm:-mx-5 mt-4 px-4 sm:px-5 py-1 flex gap-3 overflow-x-auto">
            {items.map(s => {
              const active = s.slug === current.slug
              return (
                <li key={s.slug} className="w-44 shrink-0">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => choose(s.slug)}
                    className="block w-full text-left rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2"
                    style={{ outlineColor: 'var(--nav-accent)' }}
                  >
                    <span
                      className="block aspect-video rounded-xl overflow-hidden border-2"
                      style={{ background: 'var(--nav-surface-glass)', borderColor: active ? 'var(--nav-accent)' : 'transparent' }}
                    >
                      <Cover src={s.coverUrl} fallback={s.coverFallbackUrl} />
                    </span>
                    <span
                      className="block mt-1.5 text-sm font-semibold leading-snug"
                      style={{ color: active ? 'var(--nav-accent)' : 'var(--nav-text-primary)' }}
                    >
                      {s.title}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        <a
          href={channel.href}
          target="_blank"
          rel="noopener"
          className="mt-1 inline-flex items-center min-h-[44px] text-sm font-semibold"
          style={{ color: 'var(--nav-accent)' }}
        >
          {channel.label}
        </a>
      </div>
    </section>
  )
}

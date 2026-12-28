import Link from 'next/link'
import BrandWordmark from '@/components/BrandWordmark'
import KkReviewNotice from '@/components/KkReviewNotice'
import { TOOL_CHROME, toolsIndexPath, type ToolLang } from '@/lib/tools-i18n'
import ToolLangSwitch from '@/lib/tools-i18n/ToolLangSwitch'
import {
  STORIES_CHANNEL_URL, STORIES_SLUG, publishedStories, storiesJsonLd, storiesSection, storyEmbedUrl, storyMetaLine,
} from '@/lib/stories'

// «Финансовые истории»: ролики стоят прямо на странице, плеером YouTube (решение основателя
// 29.12.2026: «не плитка, а сразу видео»). Один серверный компонент на три адреса
// (/tools/stories, /tools/kk/stories, /tools/en/stories), язык приходит из адреса.
export default function StoriesView({ lang }: { lang: ToolLang }) {
  return (
    <div className="min-h-screen" style={{ background: 'var(--nav-bg)' }}>
      {/* Строка из своего словаря, '<' уже экранирован в storiesJsonLd. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: storiesJsonLd(lang) }} />
      <div className="max-w-3xl mx-auto p-4 lg:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <BrandWordmark height={15} />
          <ToolLangSwitch slug={STORIES_SLUG} lang={lang} />
        </div>

        {/* Плашка «текст проверяется» (реестр: src/lib/kkReview.ts): под шапкой, над заголовком; вне реестра её нет. */}
        {lang === 'kk' && <KkReviewNotice className="mb-4 sm:mb-5" />}

        <h1 className="text-2xl lg:text-3xl font-bold mb-2" style={{ color: 'var(--nav-text-primary)' }}>
          {storiesSection.title[lang]}
        </h1>
        <p className="text-sm mb-7" style={{ color: 'var(--nav-text-secondary)' }}>
          {storiesSection.text[lang]}
        </p>

        <div className="grid grid-cols-1 gap-10">
          {publishedStories().map((s, i) => (
            <article key={s.slug}>
              <h2 className="text-lg lg:text-xl font-bold leading-snug text-balance mb-3" style={{ color: 'var(--nav-text-primary)' }}>
                {s.title[lang]}
              </h2>
              {/* Поверх плеера ничего не класть и не запускать его скриптом: иначе YouTube не засчитает
                  просмотр. На телефоне плеер во всю ширину экрана: YouTube просит высоту от 200 px. */}
              <div className="-mx-4 sm:mx-0 aspect-video bg-black sm:rounded-2xl overflow-hidden">
                <iframe
                  key={`${s.youtubeId}-${lang}`}
                  src={storyEmbedUrl(s.youtubeId, lang)}
                  title={s.title[lang]}
                  allow="encrypted-media; fullscreen; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  loading={i === 0 ? undefined : 'lazy'}
                  className="block w-full h-full border-0"
                />
              </div>
              <p className="text-sm mt-3" style={{ color: 'var(--nav-text-secondary)' }}>{storyMetaLine(s.duration, lang)}</p>
              <p className="text-base leading-relaxed mt-2" style={{ color: 'var(--nav-text-primary)' }}>{s.text[lang]}</p>
            </article>
          ))}
        </div>

        <div className="mt-6 flex gap-x-6 flex-wrap">
          <a href={STORIES_CHANNEL_URL} target="_blank" rel="noopener" className="inline-flex items-center min-h-[44px] text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>
            {storiesSection.channel[lang]}
          </a>
          <Link href={toolsIndexPath(lang)} className="inline-flex items-center min-h-[44px] text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>
            {TOOL_CHROME[lang].allTools}
          </Link>
        </div>
      </div>
    </div>
  )
}

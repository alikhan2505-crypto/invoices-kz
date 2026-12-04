import type { Metadata, Viewport } from 'next'
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google'
import ProductShell from '@/components/ProductShell'
import { noindexMetadata } from '@/lib/noindex'
import CrmWorkspace from './CrmWorkspace'
import InlineScript from './InlineScript'
import './crm-theme.css'

export const metadata: Metadata = noindexMetadata()

// Медиазапросы видят только системную тему: при ручном переключателе строка состояния телефона
// остаётся системной (план, раздел 8, п. 19).
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#17181B' },
    { media: '(prefers-color-scheme: light)', color: '#F3F4F6' },
  ],
}

// subsets задаёт только предзагрузку. Остальные подмножества (в latin-ext лежит ₸) next/font тоже
// хранит у нас, и браузер берёт их сам по unicode-range.
const sans = IBM_Plex_Sans({ subsets: ['latin', 'cyrillic'], variable: '--font-crm-sans', display: 'swap' })
const mono = IBM_Plex_Mono({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '600'],
  variable: '--font-crm-mono',
  display: 'swap',
})

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <InlineScript html="document.documentElement.dataset.product='crm'" />
      <div className={`${sans.variable} ${mono.variable} crm-root`}>
        <ProductShell product="crm">
          <CrmWorkspace>{children}</CrmWorkspace>
        </ProductShell>
      </div>
    </>
  )
}

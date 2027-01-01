import type { NextConfig } from "next";
import { goRedirects } from "./src/lib/goLinks";

// Дата выкладки для «О сервисе» → «Обновлено ДД.ММ.ГГГГ» (по Алматы, UTC+5):
// вычисляется один раз при сборке, поэтому всегда совпадает с последним деплоем.
const BUILD_DATE = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('.')

// Вход и кабинеты: чужой сайт не должен показывать их у себя во фрейме (кража нажатий).
// Новый раздел в src/app/(cabinet) без строки здесь роняет src/lib/nextConfigRoutes.test.ts.
const FRAME_PROTECTED = [
  'login', 'auth', 'admin', 'planner', 'crm', 'cfo', 'ai-agent', 'kaspi-shop', 'wildberries',
  'dashboard', 'create', 'history', 'invoice', 'contract', 'profile', 'salon', 'upgrade',
].map((section) => `/${section}/:path*`).concat('/kaspi-api') // /kaspi-api/docs публичная

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_DATE: BUILD_DATE },
  // /print's server side reads the curated keychain fonts straight off disk
  // from public/ at runtime -- public/fonts/print-shop/<id>.ttf -- in
  // /api/print/orders (glyph + geometry pre-check) and inside
  // src/lib/printShop/orderFulfillment.ts (STL generation), which runs from
  // /api/print/orders/[id]/payment and the Kaspi poll cron.
  //
  // Next's file tracing has to notice 20 binary files reached through a
  // path.join(process.cwd(), ...) it cannot statically resolve. The same
  // pattern does work in production today for
  // /api/salon-sites/demo/[patternId], so this is belt-and-braces rather
  // than a known breakage -- but a missing .ttf here means a paid order
  // whose STLs can never be built, so the cheap insurance is worth it.
  //
  // Keys are route globs (picomatch against the route path); values are
  // globs resolved from the project root. Verified against this version's
  // bundled docs: node_modules/next/dist/docs/01-app/03-api-reference/
  // 05-config/01-next-config-js/output.md (Next 16.3.5). Bracketed dynamic
  // segments would need escaping in a key, so '/api/print/orders/**' covers
  // the [id] route without spelling it out.
  outputFileTracingIncludes: {
    '/api/print/orders': ['public/fonts/print-shop/**/*.ttf'],
    '/api/print/orders/**': ['public/fonts/print-shop/**/*.ttf'],
    '/api/cron/kaspi-poll': ['public/fonts/print-shop/**/*.ttf'],
  },
  // Базовые заголовки безопасности (аудит 24.10.2026, дополнено 01.01.2027). Полного CSP (скрипты, стили)
  // для приложения нет: он нужен отдельным шагом с Report-Only. Запрет чужого фрейма стоит только на входе и
  // в кабинетах; публичные страницы (/view, /shop, /tools, лендинги) можно встраивать. Чат-виджету фрейм не
  // нужен: public/widget.js рисует чат прямо в странице клиента. Салоны (/s/<slug>) отдают свой CSP сами.
  async headers() {
    return [
      // Правило смотрит на адрес из запроса, до rewrites в src/proxy.ts, поэтому действует на всех поддоменах
      // одинаково, а корень поддомена (лендинг салона или продукта) не задевает.
      ...FRAME_PROTECTED.map((source) => ({
        source,
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'self'" }],
      })),
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      // Язык страниц, у которых он задан адресом. В статическом HTML <html lang>
      // всегда «ru» (корневой layout не читает cookies, иначе все публичные
      // страницы стали бы динамическими, см. src/lib/langResolve.ts), а настоящий
      // язык ставит встроенный скрипт в браузере. Поисковики и читалки, которые
      // скрипт не выполняют, узнают язык из этого заголовка (аудит 02.11.2026).
      { source: '/tools/kk/:path*', headers: [{ key: 'Content-Language', value: 'kk' }] },
      { source: '/tools/en/:path*', headers: [{ key: 'Content-Language', value: 'en' }] },
      { source: '/guides/kk/:path*', headers: [{ key: 'Content-Language', value: 'kk' }] },
    ]
  },
  // Короткие адреса для печатных QR (наклейки на машине и т.п.). QR напечатан навсегда,
  // а куда он ведёт — меняется здесь; utm показывает в аналитике, сколько людей пришло с машины.
  // permanent: false — браузеры не кешируют, поэтому цель можно поменять в любой момент.
  redirects() {
    return [
      { source: '/car', destination: '/?utm_source=car&utm_medium=decal&utm_campaign=jetour', permanent: false },
      // /qr — запасной короткий адрес на случай перепечатки QR; utm_source=car → в отчёте «точно по QR».
      { source: '/qr', destination: '/?utm_source=car&utm_medium=qr&utm_campaign=jetour', permanent: false },
      // «О приложении» слито с поддержкой. Редирект здесь (до отрисовки), а не из page.tsx:
      // там оболочка кабинета успевает отрисоваться, её запрос supabase.auth.getUser
      // обрывается переходом и пишет в консоль «TypeError: Failed to fetch».
      { source: '/profile/about', destination: '/profile/support#about', permanent: false },
      // /go/<код> — короткие ссылки для постов и рекламы: инструмент + готовая UTM-метка.
      // Таблица кодов — src/lib/goLinks.ts; неизвестный код уходит на главную.
      ...goRedirects(),
      // На поддомене CFO рабочие адреса начинаются с /cfo/…; адрес без префикса
      // (cfo.invoices.kz/settings) вёл в 404.
      {
        source: '/:section(overview|settings|plan|operations|calendar|import)',
        has: [{ type: 'host', value: 'cfo.invoices.kz' }],
        destination: '/cfo/:section',
        permanent: false,
      },
      // CRM (этап 1а, 29.11.2026, пока только для админов). На crm.invoices.kz корень
      // ведёт на рабочий стол, а адрес раздела без префикса (crm.invoices.kz/ledger)
      // в тот же раздел под /crm. Редиректы next.config идут раньше proxy, поэтому
      // строке crm в PRODUCT_HOST_ROUTES (src/lib/hostRouting.ts) переписывать нечего.
      // Список разделов растёт на этапе 1б вместе со страницами.
      {
        source: '/',
        has: [{ type: 'host', value: 'crm.invoices.kz' }],
        destination: '/crm/desk',
        permanent: false,
      },
      {
        source: '/:section(desk|counterparties|refs|ledger|accounting)',
        has: [{ type: 'host', value: 'crm.invoices.kz' }],
        destination: '/crm/:section',
        permanent: false,
      },
    ]
  },
};

export default nextConfig;

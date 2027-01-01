// Что за экран просит доступ: только короткие значения из списка, сырой User-Agent не хранится.
// Его можно подделать, поэтому это подсказка владельцу, а не доказательство.
export type DeviceKind = 'computer' | 'tablet' | 'phone' | 'unknown'
export type DeviceBrowser = 'chrome' | 'safari' | 'edge' | 'firefox' | 'yandex' | 'samsung' | 'other'

const BROWSERS: [RegExp, DeviceBrowser][] = [
  // Порядок важен: все на Chromium называют себя ещё и Chrome, а Chrome называет себя Safari.
  [/YaBrowser\//, 'yandex'],
  [/Edg(e|A|iOS)?\//, 'edge'],
  [/SamsungBrowser\//, 'samsung'],
  [/Firefox\/|FxiOS\//, 'firefox'],
  [/Chrome\/|CriOS\//, 'chrome'],
  [/Version\/.*Safari\//, 'safari'],
]

function kindOf(ua: string, touch: boolean): DeviceKind {
  if (/iPhone|iPod/.test(ua)) return 'phone'
  if (/iPad/.test(ua)) return 'tablet'
  // iPad в обычном режиме выдаёт себя за Mac; у Mac касаний нет.
  if (/Macintosh/.test(ua)) return touch ? 'tablet' : 'computer'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'phone' : 'tablet'
  if (/Windows|CrOS|Linux/.test(ua)) return 'computer'
  return 'unknown'
}

export function describeDevice(userAgent: string | null, touch: boolean): { kind: DeviceKind; browser: DeviceBrowser } {
  const ua = (userAgent ?? '').slice(0, 1000)
  return { kind: kindOf(ua, touch), browser: BROWSERS.find(([re]) => re.test(ua))?.[1] ?? 'other' }
}

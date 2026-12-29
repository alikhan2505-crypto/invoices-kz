import { WATERMARK_PNG_BASE64 } from './docWatermarkPng'

// Бледный водяной знак INVOICES.KZ на документах с бесплатного тарифа и из
// бесплатных /tools (решение основателя 14.10.2026, вариант «бледный логотип
// фоном»). Плитка PNG фоном <body>: одинаково ложится на экран, на печать
// (каждая страница — print-color-adjust: exact, иначе Chrome не печатает фон)
// и в html2pdf (html2canvas рисует фоны). Таблицы со своей заливкой знак
// перекрывают — так и задумано, текст документа всегда читается.
//
// Именно PNG, не SVG (№ 49, 29.12.2026). html2canvas кладёт фон через createPattern, и после SVG-узора
// WebKit (Safari, любой браузер на iPhone) запрещает читать холст: SecurityError, «Скачать PDF» и «Отправить»
// файла не дают. PNG вшит в документ, чтобы он оставался самодостаточным. Размер плитки задаёт background-size.
const TILE_URL = `url("data:image/png;base64,${WATERMARK_PNG_BASE64}")`

/** CSS-правило; подключать в <style> документа, а на <body> ставить class="ikz-wm". */
export const WATERMARK_CSS =
  `body.ikz-wm { background-image: ${TILE_URL}; background-repeat: repeat; background-size: 460px 300px; ` +
  `-webkit-print-color-adjust: exact; print-color-adjust: exact; }`

export function watermarkCss(on: boolean | undefined): string {
  return on ? WATERMARK_CSS : ''
}

export function watermarkBodyClass(on: boolean | undefined): string {
  return on ? ' class="ikz-wm"' : ''
}

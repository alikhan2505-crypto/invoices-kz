import { createHash, timingSafeEqual } from 'crypto'

// Подпись запросов и ответов Freedom Pay (Merchant API, docs.freedompay.kz).
// pg_sig = MD5 строки: «имя скрипта; значения ВСЕХ параметров, кроме pg_sig,
// по алфавиту их имён; секретный ключ», через «;». Имя скрипта — последний
// сегмент пути URL (у нашего колбэка /api/payment/card/result это «result»).
// В подпись входят и свои параметры без префикса pg_.
// Пример из документации: ключ test_secret_key, строка
// «init_payment.php;100;KZT;Order #1001;12345;order_1001;a1b2c3d4;test_secret_key»
// даёт b9ad75871668ca040f80f5f6b530e6ed (проверяется в sign.test.ts).

export function signParams(script: string, params: Record<string, string>, secret: string): string {
  const names = Object.keys(params).filter(k => k !== 'pg_sig').sort()
  const base = [script, ...names.map(k => params[k]), secret].join(';')
  return createHash('md5').update(base, 'utf8').digest('hex')
}

/** Сравнение подписи за постоянное время. Пустая или чужой длины подпись не проходит. */
export function verifySignature(script: string, params: Record<string, string>, secret: string): boolean {
  const given = params.pg_sig
  if (!given || !secret) return false
  const expected = signParams(script, params, secret)
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(String(given).toLowerCase(), 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Последний сегмент пути без query: для /api/payment/card/result это «result». */
export function scriptNameFromUrl(url: string): string {
  const path = url.split('?')[0].split('#')[0]
  const seg = path.split('/').filter(Boolean)
  // «https://host» без пути: сегмент — сам хост, а не скрипт.
  if (/^https?:\/\/[^/]+$/i.test(path)) return ''
  if (path.endsWith('/')) return ''
  return seg[seg.length - 1] ?? ''
}

/** Плоский XML ответа Freedom Pay: <response><pg_status>ok</pg_status>…</response>. */
export function parseFlatXml(xml: string): Record<string, string> {
  const out: Record<string, string> = {}
  const wrapped = /<response>([\s\S]*)<\/response>/.exec(xml)
  const inner = wrapped ? wrapped[1] : xml
  const re = /<([A-Za-z_][\w.-]*)>([\s\S]*?)<\/\1>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(inner))) {
    let v = m[2].trim()
    const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(v)
    if (cdata) v = cdata[1]
    else v = v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    out[m[1]] = v
  }
  return out
}

export function xmlEscape(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

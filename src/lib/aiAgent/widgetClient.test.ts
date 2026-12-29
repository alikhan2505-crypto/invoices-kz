// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// Исполняем настоящий public/widget.js (сборки у него нет) с подменённым fetch:
// ответы отдаём руками, в любом порядке. Задача № 46 (29.12.2026): опрос по таймеру
// и опрос сразу после отправки уходили с одним since, и один ответ рисовался дважды.

const SOURCE = readFileSync(path.join(process.cwd(), 'public', 'widget.js'), 'utf8')
const POLL_MS = 5000

type Msg = {
  id: string
  direction: 'inbound' | 'outbound'
  text: string
  buttons: { label: string; payload: string }[] | null
  imageUrl: string | null
  createdAt: string
}
type Call = {
  url: URL
  method: string
  body: Record<string, unknown> | null
  reply: (body: unknown, status?: number) => Promise<void>
  fail: () => Promise<void>
}

let calls: Call[] = []

const flush = () => vi.advanceTimersByTimeAsync(0)
const tick = () => vi.advanceTimersByTimeAsync(POLL_MS)
const polls = () => calls.filter(c => c.method === 'GET')
const posts = () => calls.filter(c => c.method === 'POST')
const sinceOf = (c: Call) => c.url.searchParams.get('since')

function msg(id: string, createdAt: string, over: Partial<Msg> = {}): Msg {
  return { id, direction: 'outbound', text: `ответ ${id}`, buttons: null, imageUrl: null, createdAt, ...over }
}

function mountWidget() {
  const script = document.createElement('script')
  script.setAttribute('data-key', 'wgt_0123456789abcdef01234567')
  Object.defineProperty(document, 'currentScript', { value: script, configurable: true })
  new Function(SOURCE)()
  const root = (document.body.lastElementChild as HTMLElement).shadowRoot!
  const texts = (selector: string) => Array.from(root.querySelectorAll(selector)).map(el => el.textContent)
  return {
    toggle: () => (root.querySelector('.bubble') as HTMLButtonElement).click(),
    async type(text: string) {
      ;(root.querySelector('.inputRow input') as HTMLInputElement).value = text
      ;(root.querySelector('.inputRow button') as HTMLButtonElement).click()
      await flush()
    },
    answers: () => texts('.msg.out'),
    own: () => texts('.msg.in'),
    photos: () => Array.from(root.querySelectorAll('.photo')).map(el => el.getAttribute('src')),
    buttonSets: () => root.querySelectorAll('.buttons').length,
    buttons: () => Array.from(root.querySelectorAll('.btn')) as HTMLButtonElement[],
  }
}

/** Открытое окно, история пустая, первый опрос уже отвечен. */
async function openedWidget() {
  const w = mountWidget()
  w.toggle()
  await polls()[0].reply({ messages: [] })
  return w
}

beforeEach(() => {
  vi.useFakeTimers()
  calls = []
  document.body.innerHTML = ''
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn((input: string, init?: { method?: string; body?: string }) =>
    new Promise((resolve, reject) => {
      calls.push({
        url: new URL(input),
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(init.body) : null,
        reply: async (body, status = 200) => {
          resolve({ ok: status < 400, status, json: async () => body })
          await flush()
        },
        fail: async () => {
          reject(new TypeError('Failed to fetch'))
          await flush()
        },
      })
    })))
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('public/widget.js: опросы внахлёст', () => {
  const answer = msg('a1', '2026-12-29T07:29:58.123456+00:00', {
    text: 'Стрижка 5 000 ₸',
    imageUrl: 'https://example.com/photo.jpg',
    buttons: [{ label: 'Записаться', payload: 'btn:s1:0' }],
  })

  for (const order of ['по порядку', 'в обратном порядке'] as const) {
    it(`один ответ в двух опросах с одним since рисуется один раз, ответы ${order}`, async () => {
      const w = await openedWidget()
      await w.type('Сколько стоит стрижка?')
      await tick() // опрос по таймеру, пока сервер ещё готовит ответ
      await posts()[0].reply({ ok: true }) // опрос сразу после отправки
      const pair = polls().slice(1)
      expect(pair).toHaveLength(2)
      expect(sinceOf(pair[0])).toBe(sinceOf(pair[1]))

      for (const call of order === 'по порядку' ? pair : [...pair].reverse()) {
        await call.reply({ messages: [answer] })
      }

      expect(w.answers()).toEqual(['Стрижка 5 000 ₸'])
      expect(w.photos()).toEqual(['https://example.com/photo.jpg'])
      expect(w.buttonSets()).toBe(1)
      expect(w.own()).toEqual(['Сколько стоит стрижка?'])
    })
  }

  // Обе метки в одной миллисекунде: через Date они равны, а Postgres сравнивает микросекунды.
  // Нули в конце дробной части Postgres отбрасывает, поэтому длина у меток разная.
  for (const [older, newer] of [
    ['2026-12-29T07:29:58.123456+00:00', '2026-12-29T07:29:58.123789+00:00'],
    ['2026-12-29T07:29:58.1234+00:00', '2026-12-29T07:29:58.12345+00:00'],
    ['2026-12-29T07:29:58+00:00', '2026-12-29T07:29:58.000001+00:00'],
    ['2026-12-29T07:29:59.9+00:00', '2026-12-29T07:30:00+00:00'],
  ]) {
    it(`поздний ответ старого опроса не двигает since назад: ${older} и ${newer}`, async () => {
      const w = await openedWidget()
      await tick()
      await tick()
      const [, slow, fast] = polls()
      await fast.reply({ messages: [msg('a1', older), msg('a2', newer)] })
      await slow.reply({ messages: [msg('a1', older)] })
      await tick()

      expect(w.answers()).toEqual(['ответ a1', 'ответ a2'])
      expect(sinceOf(polls()[3])).toBe(newer)
    })
  }

  it('ещё не показанный ответ рисуется, даже если его метка старше since', async () => {
    const w = await openedWidget()
    await tick()
    await tick()
    const [, slow, fast] = polls()
    await fast.reply({ messages: [msg('a2', '2026-12-29T07:30:02+00:00')] })
    await slow.reply({ messages: [msg('a1', '2026-12-29T07:30:01+00:00')] })
    expect(w.answers()).toEqual(['ответ a2', 'ответ a1'])
  })

  it('опрос после отправки уходит сразу, хотя предыдущий ещё висит', async () => {
    const w = await openedWidget()
    await w.type('Вы работаете сегодня?')
    await tick()
    expect(polls()).toHaveLength(2) // этот опрос так и не ответит
    await posts()[0].reply({ ok: true })
    expect(polls()).toHaveLength(3)
    await polls()[2].reply({ messages: [answer] })
    expect(w.answers()).toEqual(['Стрижка 5 000 ₸'])
  })
})

describe('public/widget.js: что должно остаться как было', () => {
  it('два разных ответа с одинаковым текстом показываются оба', async () => {
    const w = await openedWidget()
    await tick()
    await polls()[1].reply({ messages: [
      msg('a1', '2026-12-29T07:30:01+00:00', { text: 'Здравствуйте!' }),
      msg('a2', '2026-12-29T07:30:02+00:00', { text: 'Здравствуйте!' }),
    ] })
    expect(w.answers()).toEqual(['Здравствуйте!', 'Здравствуйте!'])
  })

  it('повторное открытие окна не дублирует и не теряет ответы', async () => {
    const w = mountWidget()
    w.toggle()
    w.toggle() // закрыли, первый опрос ещё в пути
    w.toggle()
    expect(polls()).toHaveLength(2)
    const a1 = msg('a1', '2026-12-29T07:30:01+00:00')
    await polls()[0].reply({ messages: [a1] })
    await polls()[1].reply({ messages: [a1] })

    w.toggle()
    await tick()
    expect(polls()).toHaveLength(2) // закрытое окно не опрашивает
    w.toggle()
    expect(sinceOf(polls()[2])).toBe(a1.createdAt)
    await polls()[2].reply({ messages: [msg('a2', '2026-12-29T07:31:00+00:00')] })
    expect(w.answers()).toEqual(['ответ a1', 'ответ a2'])
  })

  it('обрыв сети и 429 не останавливают опрос и не двигают since', async () => {
    const w = await openedWidget()
    await tick()
    const a1 = msg('a1', '2026-12-29T07:30:01.5+00:00')
    await polls()[1].reply({ messages: [a1] })
    await tick()
    await polls()[2].fail()
    await tick()
    await polls()[3].reply({ error: 'rate_limited' }, 429)
    await tick()
    expect(polls().slice(2).map(sinceOf)).toEqual([a1.createdAt, a1.createdAt, a1.createdAt])
    await polls()[4].reply({ messages: [msg('a2', '2026-12-29T07:31:00+00:00')] })
    expect(w.answers()).toEqual(['ответ a1', 'ответ a2'])
  })

  it('кнопка сценария шлёт свой payload, и следующий шаг приходит с новыми кнопками', async () => {
    const w = await openedWidget()
    await tick()
    await polls()[1].reply({ messages: [
      msg('s1', '2026-12-29T07:30:01+00:00', { buttons: [{ label: 'Цены', payload: 'btn:s1:0' }] }),
    ] })
    w.buttons()[0].click()
    await flush()
    expect(posts()[0].body).toMatchObject({ text: 'btn:s1:0', isButtonClick: true })
    expect(w.own()).toEqual([])
    await posts()[0].reply({ ok: true })
    await polls()[2].reply({ messages: [
      msg('s2', '2026-12-29T07:30:05+00:00', { buttons: [{ label: 'Назад', payload: 'btn:s2:0' }] }),
    ] })
    expect(w.answers()).toEqual(['ответ s1', 'ответ s2'])
    expect(w.buttons().map(b => b.textContent)).toEqual(['Цены', 'Назад'])
  })
})

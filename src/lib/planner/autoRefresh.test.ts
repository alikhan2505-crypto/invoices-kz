// @vitest-environment happy-dom
// Самообновление планировщика (просьба основателя 29.12): время и ответы сервера поддельные.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { startAutoRefresh, UnauthorizedError, type AutoRefresh } from './autoRefresh'
import { agendaSource } from './agenda'

type Pending = { signal: AbortSignal; ok: (v: string) => void; fail: (e: unknown) => void }

let pending: Pending[]
let applied: { data: string; background: boolean }[]
let refresher: AutoRefresh | null
let onUnauthorized: ReturnType<typeof vi.fn<() => Promise<void>>>
let hidden: boolean

const load = (signal: AbortSignal) => new Promise<string>((ok, fail) => { pending.push({ signal, ok, fail }) })
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

function start() {
  refresher = startAutoRefresh<string>({
    load,
    apply: (data, { background }) => { applied.push({ data, background }) },
    onUnauthorized,
  })
}
async function answer(i: number, v: string) { pending[i].ok(v); await tick() }
function setHidden(v: boolean) { hidden = v; document.dispatchEvent(new Event('visibilitychange')) }

beforeEach(() => {
  vi.useFakeTimers()
  pending = []; applied = []; hidden = false; refresher = null
  onUnauthorized = vi.fn(async () => {})
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
})
afterEach(() => { refresher?.stop(); vi.useRealTimers() })

describe('опрос', () => {
  it('первая загрузка сразу, дальше каждые 10 секунд', async () => {
    start()
    expect(pending).toHaveLength(1)
    await answer(0, 'a')
    await tick(9_900)
    expect(pending).toHaveLength(1)
    await tick(200)
    expect(pending).toHaveLength(2)
    await answer(1, 'b')
    expect(applied).toEqual([{ data: 'a', background: true }, { data: 'b', background: true }])
  })

  it('два опроса не идут одновременно: следующий ждёт ответа', async () => {
    start()
    await answer(0, 'a')
    await tick(10_000)
    await tick(9_000)
    expect(pending).toHaveLength(2)
    await answer(1, 'b')
    await tick(9_900)
    expect(pending).toHaveLength(2)
  })

  it('зависший запрос обрывается и не останавливает опрос', async () => {
    start()
    await tick(15_000)
    expect(pending[0].signal.aborted).toBe(true)
    await tick(3_000)
    expect(pending).toHaveLength(2)
    await answer(0, 'поздно')
    expect(applied).toEqual([])
  })

  it('в скрытой вкладке запросов нет, при возврате сразу', async () => {
    start()
    await answer(0, 'a')
    setHidden(true)
    await tick(120_000)
    expect(pending).toHaveLength(1)
    setHidden(false)
    expect(pending).toHaveLength(2)
  })

  it('ответ, пришедший в скрытую вкладку, опрос не запускает', async () => {
    start()
    setHidden(true)
    await answer(0, 'a')
    await tick(60_000)
    expect(pending).toHaveLength(1)
  })

  it('возврат в приложение: visibilitychange, pageshow и focus подряд дают один запрос', async () => {
    start()
    await answer(0, 'a')
    setHidden(true)
    await tick(60_000)
    setHidden(false)
    window.dispatchEvent(new Event('pageshow'))
    window.dispatchEvent(new Event('focus'))
    expect(pending).toHaveLength(2)
    await answer(1, 'b')
    window.dispatchEvent(new Event('focus'))
    expect(pending).toHaveLength(2)
    await tick(10_000)
    expect(pending).toHaveLength(3)
  })

  // Находка ревью: уход в фон снимал таймер, а возврат к данным моложе секунды его не ставил.
  const comeBack = () => {
    setHidden(false)
    window.dispatchEvent(new Event('pageshow'))
    window.dispatchEvent(new Event('focus'))
  }

  it('свернул и вернулся меньше чем через секунду после ответа: опрос продолжается', async () => {
    start()
    await answer(0, 'a')
    await tick(200)
    setHidden(true)
    await tick(300)
    comeBack()
    expect(pending).toHaveLength(1)
    await tick(10_000)
    expect(pending).toHaveLength(2)
  })

  it('ответ пришёл в скрытую вкладку, вернулся через полсекунды: опрос продолжается', async () => {
    start()
    setHidden(true)
    await answer(0, 'a')
    await tick(500)
    comeBack()
    expect(pending).toHaveLength(1)
    await tick(10_000)
    expect(pending).toHaveLength(2)
  })

  it('действие завершилось в скрытой вкладке, вернулся через полсекунды: опрос продолжается', async () => {
    start()
    await answer(0, 'a')
    const action = refresher!.act(async () => {})
    setHidden(true)
    await tick()
    await answer(1, 'b')
    await action
    await tick(500)
    comeBack()
    expect(pending).toHaveLength(2)
    await tick(10_000)
    expect(pending).toHaveLength(3)
  })

  it.each(['pageshow', 'focus', 'online'])('%s сам по себе обновляет сразу', async (type) => {
    start()
    await answer(0, 'a')
    setHidden(true)
    await tick(15_000)
    hidden = false
    window.dispatchEvent(new Event(type))
    expect(pending).toHaveLength(2)
  })

  it('быстрые уходы и возвраты: запрос не чаще раза в 10 секунд, но и не реже', async () => {
    start()
    await answer(0, 'a')
    for (let i = 0; i < 4; i++) {
      await tick(1_500)
      setHidden(true)
      await tick(500)
      comeBack()
    }
    expect(pending).toHaveLength(1)
    await tick(2_000)
    expect(pending).toHaveLength(2)
  })

  it('появилась связь: сразу, даже если данные свежие', async () => {
    start()
    await answer(0, 'a')
    await tick(2_000)
    window.dispatchEvent(new Event('online'))
    expect(pending).toHaveLength(2)
  })

  it('запрос, застрявший до засыпания телефона, при возврате заменяется новым', async () => {
    start()
    await answer(0, 'a')
    await tick(10_000)
    await tick(5_000)
    window.dispatchEvent(new Event('focus'))
    expect(pending).toHaveLength(3)
    expect(pending[1].signal.aborted).toBe(true)
    await tick(5_000)
    expect(pending).toHaveLength(3)
    await answer(2, 'новый')
    await answer(1, 'старый')
    expect(applied.map(a => a.data)).toEqual(['a', 'новый'])
  })

  it('после stop ни запросов, ни данных на экран', async () => {
    start()
    refresher!.stop()
    await answer(0, 'a')
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('online'))
    await tick(60_000)
    expect(pending).toHaveLength(1)
    expect(applied).toEqual([])
  })
})

describe('экран стоит без касаний', () => {
  // Каждый запрос сразу получает ответ.
  async function run(ms: number) {
    const before = pending.length
    for (let t = 0; t < ms; t += 1_000) {
      await tick(1_000)
      pending.at(-1)!.ok('x')
      await tick()
    }
    return pending.length - before
  }
  const touch = (type = 'pointerup') => { window.dispatchEvent(new Event(type)) }

  it('первые три минуты каждые 10 секунд, дальше каждые 30', async () => {
    start()
    await answer(0, 'a')
    expect(await run(180_000)).toBe(18)
    expect(await run(300_000)).toBe(10)
  })

  it.each(['pointerup', 'pointercancel', 'keydown'])('%s после простоя: свежее сразу и снова шаг 10 секунд', async (type) => {
    start()
    await answer(0, 'a')
    await run(195_000)
    const n = pending.length
    touch(type)
    expect(pending).toHaveLength(n + 1)
    await answer(n, 'b')
    expect(await run(60_000)).toBe(6)
  })

  it('касание после простоя, а данным меньше 10 секунд: запрос через остаток, не через 30 секунд', async () => {
    start()
    await answer(0, 'a')
    await run(214_000)
    const n = pending.length
    touch()
    expect(pending).toHaveLength(n)
    await tick(5_900)
    expect(pending).toHaveLength(n)
    await tick(200)
    expect(pending).toHaveLength(n + 1)
  })

  it('касания, пока экраном пользуются, запросов не добавляют и продлевают частый шаг', async () => {
    start()
    await answer(0, 'a')
    await run(175_000)
    const n = pending.length
    for (let i = 0; i < 20; i++) touch()
    expect(pending).toHaveLength(n)
    expect(await run(180_000)).toBe(18)
  })

  it('касание не обрывает запрос, который уже в пути', async () => {
    start()
    await answer(0, 'a')
    await run(209_000)
    await tick(1_000)
    const n = pending.length
    await tick(5_000)
    touch()
    expect(pending).toHaveLength(n)
    expect(pending[n - 1].signal.aborted).toBe(false)
  })

  it('возврат в приложение после простоя: сразу и снова шаг 10 секунд', async () => {
    start()
    await answer(0, 'a')
    await run(200_000)
    setHidden(true)
    await tick(3600_000)
    const n = pending.length
    setHidden(false)
    expect(pending).toHaveLength(n + 1)
    await answer(n, 'b')
    expect(await run(60_000)).toBe(6)
  })

  it('связь мигает, человека нет: шаг остаётся 30 секунд', async () => {
    start()
    await answer(0, 'a')
    await run(200_000)
    window.dispatchEvent(new Event('online'))
    await answer(pending.length - 1, 'b')
    expect(await run(60_000)).toBe(2)
  })

  it('слушатели касаний пассивные и снимаются вместе с опросом', async () => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    start()
    const touches = add.mock.calls.filter(c => ['pointerup', 'pointercancel', 'keydown'].includes(c[0]))
    expect(touches).toHaveLength(3)
    for (const [type, fn, options] of touches) {
      expect(options).toMatchObject({ passive: true, capture: true })
      refresher!.stop()
      expect(remove.mock.calls.some(c => c[0] === type && c[1] === fn && (c[2] as { capture?: boolean })?.capture === true)).toBe(true)
    }
    await tick(400_000)
    touch()
    expect(pending).toHaveLength(1)
  })
})

// Звук включён и разблокирован: скрытая вкладка на компьютере тоже узнаёт о заявках (просьба основателя 29.12).
describe('скрытая вкладка со звуком', () => {
  let sound: boolean
  const infos: { background: boolean; hidden: boolean }[] = []
  beforeEach(() => { sound = true; infos.length = 0 })
  function startWithSound() {
    refresher = startAutoRefresh<string>({
      load: (signal, info) => { infos.push(info); return load(signal) },
      apply: (data, { background }) => { applied.push({ data, background }) },
      onUnauthorized,
      pollHidden: () => sound,
    })
  }

  it('раз в 60 секунд, ответ доходит до экрана', async () => {
    startWithSound()
    await answer(0, 'a')
    setHidden(true)
    await tick(59_900)
    expect(pending).toHaveLength(1)
    await tick(200)
    expect(pending).toHaveLength(2)
    expect(infos.at(-1)).toEqual({ background: true, hidden: true })
    await answer(1, 'b')
    expect(applied.at(-1)?.data).toBe('b')
    await tick(60_000)
    expect(pending).toHaveLength(3)
  })

  it('звук выключен или уснул: запросов нет, как раньше', async () => {
    startWithSound()
    await answer(0, 'a')
    setHidden(true)
    sound = false
    await tick(300_000)
    expect(pending).toHaveLength(1)
    setHidden(false)
    expect(pending).toHaveLength(2)
  })

  it('звук стал доступен уже после ухода с вкладки: опрос начинается', async () => {
    startWithSound()
    await answer(0, 'a')
    sound = false
    setHidden(true)
    await tick(2_000)
    sound = true
    await tick(58_100)
    expect(pending).toHaveLength(2)
  })

  it('звук в скрытой вкладке уснул и ожил сам: опрос продолжается, без звука запросов нет', async () => {
    startWithSound()
    await answer(0, 'a')
    setHidden(true)
    await tick(30_000)
    sound = false
    await tick(120_000)
    expect(pending).toHaveLength(1)
    sound = true
    await tick(60_100)
    expect(pending).toHaveLength(2)
    await answer(1, 'b')
    await tick(60_100)
    expect(pending).toHaveLength(3)
  })

  it('сбой и мигание связи опрос не учащают', async () => {
    startWithSound()
    await answer(0, 'a')
    setHidden(true)
    await tick(60_000)
    pending[1].fail(new Error('x'))
    await tick(30_000)
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('focus'))
    await tick(29_000)
    expect(pending).toHaveLength(2)
    await tick(1_100)
    expect(pending).toHaveLength(3)
  })

  it('возврат к вкладке: сразу и снова шаг 10 секунд', async () => {
    startWithSound()
    await answer(0, 'a')
    setHidden(true)
    await tick(30_000)
    setHidden(false)
    expect(pending).toHaveLength(2)
    expect(infos.at(-1)).toEqual({ background: true, hidden: false })
    await answer(1, 'b')
    await tick(10_000)
    expect(pending).toHaveLength(3)
  })

  it('пока идёт действие, молчит и скрытая вкладка', async () => {
    startWithSound()
    await answer(0, 'a')
    void refresher!.act(() => new Promise(() => {}))
    setHidden(true)
    await tick(25_000)
    expect(pending).toHaveLength(1)
  })
})

describe('сколько вызовов сервера', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  async function count(ms: number, touchEveryMs: number) {
    const calls = { live: 0, full: 0 }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      // Не Response: его тело читается в настоящем времени, а оно здесь поддельное.
      const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
      if (url.includes('view=live')) { calls.live++; return reply({ bookings: [], drafts: [] }) }
      calls.full++
      return reply({ bookings: [], drafts: [] })
    }))
    const source = agendaSource()
    refresher = startAutoRefresh({ load: source.load, apply: source.applied, onUnauthorized })
    for (let t = 0; t < ms; t += 60_000) {
      await tick(60_000)
      if (touchEveryMs && (t + 60_000) % touchEveryMs === 0) window.dispatchEvent(new Event('pointerup'))
    }
    return calls
  }

  it('час, пока экраном пользуются: 360 опросов, 12-13 из них полные (по два вызова)', async () => {
    const { live, full } = await count(3600_000, 120_000)
    expect(full).toBeLessThanOrEqual(26)
    expect(live + full / 2).toBeGreaterThanOrEqual(359)
    expect(live + full / 2).toBeLessThanOrEqual(361)
  })

  it('12 часов простоя: меньше 1 700 вызовов вместо 8 600', async () => {
    const { live, full } = await count(12 * 3600_000, 0)
    expect(live + full).toBeLessThan(1_700)
    expect(live + full).toBeGreaterThan(1_400)
  })
})

describe('сбои', () => {
  it('обрыв: данные не трогаем, повтор через 3 секунды, дальше обычный шаг', async () => {
    start()
    await answer(0, 'a')
    await tick(10_000)
    pending[1].fail(new TypeError('Failed to fetch'))
    await tick()
    await tick(3_000)
    expect(pending).toHaveLength(3)
    pending[2].fail(new Error('502'))
    await tick()
    await tick(9_900)
    expect(pending).toHaveLength(3)
    await tick(200)
    expect(pending).toHaveLength(4)
    await answer(3, 'b')
    expect(applied.map(a => a.data)).toEqual(['a', 'b'])
  })

  it('неудача сразу после возврата не мешает следующему сигналу повторить', async () => {
    start()
    await answer(0, 'a')
    setHidden(true)
    await tick(15_000)
    hidden = false
    window.dispatchEvent(new Event('pageshow'))
    pending[1].fail(new TypeError('Load failed'))
    await tick()
    window.dispatchEvent(new Event('focus'))
    expect(pending).toHaveLength(3)
  })

  it('401: один вызов проверки входа, пока она идёт, запросов нет', async () => {
    let done = () => {}
    onUnauthorized.mockImplementation(() => new Promise<void>(r => { done = r }))
    start()
    await answer(0, 'a')
    await tick(10_000)
    pending[1].fail(new UnauthorizedError())
    await tick()
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('online'))
    await tick(120_000)
    expect(pending).toHaveLength(2)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    done()
    await tick()
    await tick(10_000)
    expect(pending).toHaveLength(3)
  })

  it('проверка входа сама оборвалась: опрос продолжается', async () => {
    onUnauthorized.mockRejectedValue(new TypeError('Failed to fetch'))
    start()
    pending[0].fail(new UnauthorizedError())
    await tick()
    await tick(10_000)
    expect(pending).toHaveLength(2)
  })
})

describe('действие человека', () => {
  it('ответ опроса, начатого до действия, на экран не попадает; после действия данные свежие', async () => {
    start()
    await answer(0, 'a')
    await tick(10_000)
    let finish = () => {}
    const action = refresher!.act(() => new Promise<void>(r => { finish = r }))
    await answer(1, 'черновик ещё ждёт')
    expect(applied.map(a => a.data)).toEqual(['a'])
    window.dispatchEvent(new Event('focus'))
    await tick(30_000)
    expect(pending).toHaveLength(2)
    finish()
    await tick()
    expect(pending).toHaveLength(3)
    await answer(2, 'подтверждён')
    await action
    expect(applied[1]).toEqual({ data: 'подтверждён', background: false })
    await tick(10_000)
    expect(pending).toHaveLength(4)
  })

  it('act возвращает результат действия и ждёт свежих данных', async () => {
    start()
    await answer(0, 'a')
    let result: string | null = null
    void refresher!.act(async () => 'готово').then(r => { result = r })
    await tick()
    expect(result).toBeNull()
    await answer(1, 'b')
    expect(result).toBe('готово')
  })

  it('два действия сразу: фон молчит до конца второго, старый ответ не перекрывает новый', async () => {
    start()
    await answer(0, 'a')
    let endA = () => {}, endB = () => {}
    const a = refresher!.act(() => new Promise<void>(r => { endA = r }))
    const b = refresher!.act(() => new Promise<void>(r => { endB = r }))
    endA(); await tick()
    endB(); await tick()
    expect(pending).toHaveLength(3)
    await answer(2, 'после обоих')
    await answer(1, 'после первого')
    await Promise.all([a, b])
    expect(applied.map(x => x.data)).toEqual(['a', 'после обоих'])
  })

  it('действие зависло без связи: через 30 секунд обрывается, данные свежие, опрос живёт', async () => {
    start()
    await answer(0, 'a')
    const action = refresher!.act(signal => new Promise<string>(r => {
      signal.addEventListener('abort', () => r('не удалось'), { once: true })
    }))
    await tick(29_900)
    expect(pending).toHaveLength(1)
    await tick(200)
    expect(pending).toHaveLength(2)
    await answer(1, 'b')
    expect(await action).toBe('не удалось')
    expect(applied.at(-1)).toEqual({ data: 'b', background: false })
    await tick(10_000)
    expect(pending).toHaveLength(3)
  })

  it('действие упало или данные после него не пришли: опрос живёт', async () => {
    start()
    await answer(0, 'a')
    const action = refresher!.act(async () => { throw new Error('сеть') })
    const seen = expect(action).rejects.toThrow('сеть')
    await tick()
    pending[1].fail(new TypeError('Failed to fetch'))
    await seen
    await tick(3_000)
    expect(pending).toHaveLength(3)
  })
})

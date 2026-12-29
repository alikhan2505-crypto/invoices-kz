// @vitest-environment happy-dom
// Самообновление планировщика (просьба основателя 29.12): время и ответы сервера поддельные.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { startAutoRefresh, UnauthorizedError, type AutoRefresh } from './autoRefresh'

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
    await tick(5_000)
    window.dispatchEvent(new Event(type))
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
    await tick(5_000)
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

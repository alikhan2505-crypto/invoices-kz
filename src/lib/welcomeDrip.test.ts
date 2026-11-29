import { describe, it, expect, vi, afterEach } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  STEPS, DAILY_STEPS, INSTANT_STEP, LAUNCH, SETUP_LAUNCH, MIN_GAP_HOURS,
  pickDailyStep, dailyWindow, instantWindow, trialUntil, trackedUrl, needsSetupReminder,
  trialEndsSoon, TRIAL_ENDING_WINDOW_HOURS,
  isEmailConfirmed, getAuthIdentity, makeRecipientResolver, sendDrip, dripIdempotencyKey,
  type DripProfile,
} from './welcomeDrip'
import { PLAN_PRICES } from '@/lib/plans/pricing'

const DAY = 86_400_000
const HOUR = 3_600_000
const created = '2026-10-20T06:00:00.000Z'
const createdMs = new Date(created).getTime()
const at = (days: number) => createdMs + days * DAY
const profile: DripProfile = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'user@example.com',
  created_at: created,
  trial_expires_at: new Date(createdMs + 7 * DAY).toISOString(),
}
const UNSUB = 'https://invoices.kz/api/email/unsubscribe?u=x&amp;t=y'
const step = (n: number) => STEPS.find(s => s.n === n)!
const html = (n: number, now = at(0.01)) => step(n).html(UNSUB, profile, now)
const stripTags = (s: string) => s.replace(/<[^>]+>/g, ' ')

describe('welcome drip schedule', () => {
  it('keeps step numbers unique and the sequence 10 min → 1 → 3 → 7 days', () => {
    expect(new Set(STEPS.map(s => s.n)).size).toBe(STEPS.length)
    expect(step(INSTANT_STEP).afterDays).toBeUndefined()
    expect(DAILY_STEPS.map(s => s.afterDays)).toEqual([1, 1, 3, 5, 7])
    // Старые номера не меняют смысла: 2 — 3-й день, 3 — 7-й день, 4 — сутки, 5 — сутки без реквизитов.
    expect(step(2).afterDays).toBe(3)
    expect(step(3).afterDays).toBe(7)
    expect(step(4).afterDays).toBe(1)
    expect(step(5).afterDays).toBe(1)
  })

  it('daily windows of different days do not overlap; same-day steps are mutual alternatives', () => {
    const windows = DAILY_STEPS.map(dailyWindow)
    for (let i = 1; i < windows.length; i++) {
      if (DAILY_STEPS[i].afterDays === DAILY_STEPS[i - 1].afterDays) {
        expect(windows[i]).toEqual(windows[i - 1])
        expect(DAILY_STEPS[i].excludes).toContain(DAILY_STEPS[i - 1].n)
        expect(DAILY_STEPS[i - 1].excludes).toContain(DAILY_STEPS[i].n)
      } else {
        expect(windows[i].from).toBeGreaterThanOrEqual(windows[i - 1].to)
      }
    }
    expect(windows[0]).toEqual({ from: 1, to: 3 })
  })

  it('picks nothing before day 1 (welcome is the instant hook)', () => {
    expect(pickDailyStep(created, [], at(0.5))).toBeNull()
  })

  it('picks the services mail after one day, tips on day 3, feedback on day 7', () => {
    expect(pickDailyStep(created, [], at(1.1))?.n).toBe(4)
    expect(pickDailyStep(created, [{ step: 4, sent_at: new Date(at(1.1)).toISOString() }], at(3.1))?.n).toBe(2)
    expect(pickDailyStep(created, [
      { step: 4, sent_at: new Date(at(1.1)).toISOString() },
      { step: 2, sent_at: new Date(at(3.1)).toISOString() },
    ], at(7.1))?.n).toBe(3)
  })

  it('does not resend a step already sent', () => {
    expect(pickDailyStep(created, [{ step: 4, sent_at: new Date(at(1.1)).toISOString() }], at(2.2))).toBeNull()
  })

  it('never sends two mails within MIN_GAP_HOURS, including right after the welcome', () => {
    const welcomeSent = { step: INSTANT_STEP, sent_at: new Date(at(1.1) - 2 * HOUR).toISOString() }
    expect(pickDailyStep(created, [welcomeSent], at(1.1))).toBeNull()
    const longAgo = { step: INSTANT_STEP, sent_at: new Date(at(1.1) - (MIN_GAP_HOURS + 1) * HOUR).toISOString() }
    expect(pickDailyStep(created, [longAgo], at(1.1))?.n).toBe(4)
  })

  it('does not catch up stale steps outside their window', () => {
    // День 2 после пропуска: шаг «через сутки» ещё в окне.
    expect(pickDailyStep(created, [], at(2.5))?.n).toBe(4)
    // День 5: окно 3-го дня закрылось, 7-го ещё не открылось.
    expect(pickDailyStep(created, [], at(5.5))).toBeNull()
    // День 10: всё прошло.
    expect(pickDailyStep(created, [], at(10))).toBeNull()
  })

  it('accounts that got old step 1 from the previous code get the services mail, not a second welcome', () => {
    const oldStep1 = { step: 1, sent_at: new Date(at(1.2)).toISOString() }
    expect(pickDailyStep(created, [oldStep1], at(2.2))?.n).toBe(4)
    expect(pickDailyStep(created, [oldStep1], at(2.2))?.n).not.toBe(INSTANT_STEP)
  })

  it('never writes to accounts created before LAUNCH', () => {
    const old = new Date(new Date(LAUNCH).getTime() - DAY).toISOString()
    expect(pickDailyStep(old, [], new Date(old).getTime() + 1.5 * DAY)).toBeNull()
  })
})

describe('trial-ending mail (step 6, 29.11.2026)', () => {
  const trialEnd = createdMs + 7 * DAY
  const onTrial = { trialEndsMs: trialEnd }
  const tips = { step: 2, sent_at: new Date(at(3.1)).toISOString() }

  it('goes on day 5–6 while the trial is running and ends within 52 hours', () => {
    expect(TRIAL_ENDING_WINDOW_HOURS).toBe(52)
    expect(pickDailyStep(created, [tips], at(5.2), undefined, onTrial)?.n).toBe(6)
    expect(trialEndsSoon(onTrial, at(5.2))).toBe(true)
  })

  it('is skipped for paid, bonus or expired accounts (no trial context) and when the trial is far off', () => {
    expect(pickDailyStep(created, [tips], at(5.2), undefined, { trialEndsMs: null })).toBeNull()
    expect(pickDailyStep(created, [tips], at(5.2))).toBeNull()
    // Пробный продлён (например, +7 дней за друга): до конца ещё больше 52 ч.
    expect(pickDailyStep(created, [tips], at(5.2), undefined, { trialEndsMs: trialEnd + 7 * DAY })).toBeNull()
    expect(trialEndsSoon({ trialEndsMs: at(5) }, at(5.2))).toBe(false)
  })

  it('is sent once and the day-7 feedback mail still follows', () => {
    const sent = [tips, { step: 6, sent_at: new Date(at(5.2)).toISOString() }]
    expect(pickDailyStep(created, sent, at(6.3), undefined, onTrial)).toBeNull()
    expect(pickDailyStep(created, sent, at(7.1), undefined, onTrial)?.n).toBe(3)
  })

  it('mentions КП, АВР и накладные only for a docs trial', () => {
    const plain = stripTags(step(6).html(UNSUB, profile, at(5.2)))
    const docs = stripTags(step(6).html(UNSUB, { ...profile, trial_docs: true }, at(5.2)))
    expect(plain).not.toContain('вместе с КП')
    expect(docs).toContain('вместе с КП, АВР и накладными')
    expect(docs).toContain('КП, АВР и накладные останутся только на «Про»')
  })

  it('names the end date, both paid plans with current prices, and leads to /upgrade through /login', () => {
    const h = html(6, at(5.2))
    const text = stripTags(h)
    expect(text).toContain(trialUntil(profile.trial_expires_at, at(5.2)))
    expect(text).toContain(PLAN_PRICES.basic.monthly.toLocaleString('ru-RU'))
    expect(text).toContain(PLAN_PRICES.pro.monthly.toLocaleString('ru-RU'))
    expect(h).toContain('/login?next=%2Fupgrade')
  })

  describe('day-1 mail depends on the cabinet (step 5 replaces step 4)', () => {
    const fresh = '2026-11-10T06:00:00.000Z'
    const fMs = new Date(fresh).getTime()
    const fAt = (days: number) => fMs + days * DAY
    const none = { requisites: false, bank: false }
    const noBank = { requisites: true, bank: false }
    const ready = { requisites: true, bank: true }

    it('sends the setup reminder instead of services when requisites or bank are missing', () => {
      expect(pickDailyStep(fresh, [], fAt(1.1), none)?.n).toBe(5)
      expect(pickDailyStep(fresh, [], fAt(1.1), noBank)?.n).toBe(5)
      expect(pickDailyStep(fresh, [], fAt(1.1), { requisites: false, bank: true })?.n).toBe(5)
      expect(pickDailyStep(fresh, [], fAt(1.1), ready)?.n).toBe(4)
    })

    it('sends only one of the two: no services mail after the reminder, even once the cabinet is filled', () => {
      const s5 = [{ step: 5, sent_at: new Date(fAt(1.1)).toISOString() }]
      expect(pickDailyStep(fresh, s5, fAt(2.2), ready)).toBeNull()
      expect(pickDailyStep(fresh, s5, fAt(2.2), none)).toBeNull()
      const s4 = [{ step: 4, sent_at: new Date(fAt(1.1)).toISOString() }]
      expect(pickDailyStep(fresh, s4, fAt(2.2), none)).toBeNull()
      // Дальше цепочка идёт как обычно.
      expect(pickDailyStep(fresh, s5, fAt(3.1), none)?.n).toBe(2)
    })

    it('unknown cabinet state keeps the old services mail (never nags on a failed query)', () => {
      expect(pickDailyStep(fresh, [], fAt(1.1))?.n).toBe(4)
      expect(pickDailyStep(fresh, [], fAt(1.1), undefined)?.n).toBe(4)
    })

    it('accounts registered before SETUP_LAUNCH keep the services mail', () => {
      const before = new Date(new Date(SETUP_LAUNCH).getTime() - HOUR).toISOString()
      const bMs = new Date(before).getTime()
      expect(pickDailyStep(before, [], bMs + 1.1 * DAY, none)?.n).toBe(4)
      expect(needsSetupReminder(none, bMs)).toBe(false)
      expect(needsSetupReminder(none, new Date(SETUP_LAUNCH).getTime())).toBe(true)
    })

    it('still respects the gap after the welcome mail and the window', () => {
      const welcomeSent = { step: INSTANT_STEP, sent_at: new Date(fAt(1.1) - 2 * HOUR).toISOString() }
      expect(pickDailyStep(fresh, [welcomeSent], fAt(1.1), none)).toBeNull()
      expect(pickDailyStep(fresh, [], fAt(0.5), none)).toBeNull()
      expect(pickDailyStep(fresh, [], fAt(3.1), none)?.n).toBe(2)
    })
  })

  it('instant window is 10 minutes to 24 hours old, never before LAUNCH', () => {
    const now = at(3)
    const w = instantWindow(now)
    expect(new Date(w.olderThan).getTime()).toBe(now - 10 * 60_000)
    expect(new Date(w.newerThan).getTime()).toBe(now - 24 * HOUR)
    const early = instantWindow(new Date(LAUNCH).getTime() + HOUR)
    expect(w.newerThan < w.olderThan).toBe(true)
    expect(new Date(early.newerThan).getTime()).toBe(new Date(LAUNCH).getTime())
  })
})

describe('welcome drip content', () => {
  it('welcome mail explains the profile bonus honestly and has both CTAs', () => {
    const h = html(INSTANT_STEP)
    const text = stripTags(h)
    expect(text).toContain('100 ₸')
    expect(text).toContain('300 ₸')
    expect(text).toContain('госреестр')
    expect(text).toContain('ИИК')
    expect(text).toMatch(/[Пп]одпись или печать/)
    expect(text).toContain('один раз на БИН')
    expect(text).toContain('тариф Про')
    expect(h).toContain('https://invoices.kz/profile?utm_source=drip&amp;utm_medium=email&amp;utm_campaign=d0')
    expect(h).toContain('https://invoices.kz/create?utm_source=drip&amp;utm_medium=email&amp;utm_campaign=d0')
    expect(text).toContain('Заполнить профиль')
    expect(text).toContain('Выставить счёт')
    expect(h).toContain(UNSUB)
  })

  it('welcome mail shows the trial line only while the trial is active', () => {
    expect(stripTags(html(INSTANT_STEP))).toContain('Пробный период до 27 октября')
    const noTrial = step(INSTANT_STEP).html(UNSUB, { ...profile, trial_expires_at: null }, at(0.01))
    expect(stripTags(noTrial)).not.toContain('Пробный период')
    const expired = step(INSTANT_STEP).html(UNSUB, profile, at(8))
    expect(stripTags(expired)).not.toContain('Пробный период')
  })

  it('services mail lists every product with its own host and never advertises Витрина', () => {
    const h = html(4)
    for (const host of ['https://kaspi.invoices.kz', 'https://agent.invoices.kz', 'https://api.invoices.kz', 'https://invoices.kz/tools', 'https://invoices.kz/create']) {
      expect(h).toContain(host)
    }
    const text = stripTags(h)
    for (const name of ['Счета', 'Kaspi Bot', 'ИИ-агент', 'Kaspi Cashier API', 'Бесплатные инструменты', 'Telegram']) {
      expect(text).toContain(name)
    }
  })

  it('setup reminder lists exactly the wizard steps that are missing', () => {
    const mail = (setup: { requisites: boolean; bank: boolean }) => step(5).html(UNSUB, { ...profile, setup }, at(1.1))
    const both = stripTags(mail({ requisites: false, bank: false }))
    expect(both).toContain('нет реквизитов компании и банковского счёта')
    expect(both).toContain('БИН или ИИН')
    expect(both).toContain('Банк и ИИК')
    expect(both).toContain('в том же браузере, где откроете кабинет')
    expect(both).toContain('целиком или частью')
    expect(both).toContain('За проверенные реквизиты и банковский счёт')

    const bankOnly = stripTags(mail({ requisites: true, bank: false }))
    expect(bankOnly).toContain('нет банковского счёта')
    expect(bankOnly).not.toContain('БИН или ИИН')
    // Бесплатные КП/акт/накладная банк не сохраняют — обещать одну кнопку для банка нельзя.
    expect(bankOnly).not.toContain('бесплатных инструментах')
    expect(bankOnly).toContain('За банковский счёт начисляем 100 ₸ в кошелёк, если реквизиты подтверждены по госреестру')
    expect(mail({ requisites: true, bank: false })).toContain('Выберите банк и вставьте ИИК')

    const reqOnly = stripTags(mail({ requisites: false, bank: true }))
    expect(reqOnly).toContain('нет реквизитов компании.')
    // Банк уже есть: мастер шаг «банк» не покажет, письмо его тоже не просит.
    expect(reqOnly).not.toContain('Банк и ИИК')
    expect(reqOnly).toContain('За проверенные реквизиты начисляем 100 ₸')
    expect(mail({ requisites: false, bank: true })).toContain('Введите БИН и нажмите')
  })

  it('setup reminder goes through /login?next=/dashboard so a logged-out reader lands on the wizard', () => {
    const h = step(5).html(UNSUB, { ...profile, setup: { requisites: false, bank: false } }, at(1.1))
    expect(h).toContain('https://invoices.kz/login?next=%2Fdashboard&amp;utm_source=drip&amp;utm_medium=email&amp;utm_campaign=d1s')
    const href = h.match(/href="(https:\/\/invoices\.kz\/login[^"]+)"/)![1].replace(/&amp;/g, '&')
    expect(new URL(href).searchParams.get('next')).toBe('/dashboard')
    expect(stripTags(h)).toContain('Заполнить за минуту')
    expect(stripTags(h)).toContain('один раз на БИН')
  })

  it('no mail advertises the disabled Витрина, and each has at most one emoji and an unsubscribe link', () => {
    for (const s of STEPS) {
      const h = s.html(UNSUB, profile, at(0.01))
      expect(h).not.toMatch(/[Вв]итрин/)
      expect((h.match(/\p{Extended_Pictographic}/gu) ?? []).length).toBeLessThanOrEqual(1)
      expect(h).toContain('Отписаться')
      expect(h).toContain(UNSUB)
      expect(h).toContain('name="viewport"')
      expect(s.subject.length).toBeLessThan(80)
    }
  })

  it('every /tools/<slug> link points at a tool that exists', () => {
    const toolsDir = path.resolve(__dirname, '../app/tools')
    for (const s of STEPS) {
      for (const m of s.html(UNSUB, profile, at(0.01)).matchAll(/invoices\.kz\/tools\/([a-z-]+)/g)) {
        expect(fs.existsSync(path.join(toolsDir, m[1], 'page.tsx')), m[1]).toBe(true)
      }
    }
  })

  it('every link carries utm tags', () => {
    for (const s of STEPS) {
      const hrefs = [...s.html(UNSUB, profile, at(0.01)).matchAll(/href="([^"]+)"/g)].map(m => m[1]).filter(u => u !== UNSUB)
      if (s.n !== 3) expect(hrefs.length).toBeGreaterThan(0) // «Чего не хватило?» — призыв ответить, без ссылок
      for (const u of hrefs) expect(u).toContain('utm_source=drip')
    }
  })
})

describe('helpers', () => {
  it('trialUntil formats in Almaty time and hides past dates', () => {
    expect(trialUntil('2026-10-22T20:00:00Z', at(0))).toBe('23 октября')
    expect(trialUntil('2026-10-01T00:00:00Z', at(0))).toBe('')
    expect(trialUntil(null)).toBe('')
    expect(trialUntil('garbage')).toBe('')
  })

  it('trackedUrl keeps existing query and escapes &', () => {
    expect(trackedUrl('https://invoices.kz/tools?x=1', 'd1')).toBe('https://invoices.kz/tools?x=1&amp;utm_source=drip&amp;utm_medium=email&amp;utm_campaign=d1')
  })
})

describe('review fixes 15.10', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('reads offset-less profiles.created_at (timestamp without tz) as UTC', () => {
    // Так PostgREST отдаёт profiles.created_at — без «Z». Результат не должен
    // зависеть от часового пояса процесса.
    const raw = '2026-10-20T06:00:00.123456'
    expect(pickDailyStep(raw, [], at(1) + 30 * 60_000)?.n).toBe(4)
    // Ровно за 30 минут до суток — ещё рано; при сдвиге на +5 ч было бы уже «можно».
    expect(pickDailyStep(raw, [], at(1) - 30 * 60_000)).toBeNull()
    expect(pickDailyStep('2026-10-20 06:00:00', [], at(1) + 60_000)?.n).toBe(4)
  })

  it('welcome mail promises signature/stamp in the PDF only while a trial is active', () => {
    const withTrial = stripTags(html(INSTANT_STEP))
    expect(withTrial).toContain('подпись и печать подставятся в PDF сами')
    const noTrial = stripTags(step(INSTANT_STEP).html(UNSUB, { ...profile, trial_expires_at: null }, at(0.01)))
    expect(noTrial).not.toContain('подпись и печать подставятся в PDF сами')
    expect(noTrial).toContain('на тарифах «Базовый» и «Про»')
  })

  it('welcome mail says the bank bonus needs verified requisites first', () => {
    expect(stripTags(html(INSTANT_STEP))).toContain('после проверки реквизитов')
  })

  it('services mail separates Pro-only cabinet КП/АВР from the free one-off generators', () => {
    const text = stripTags(html(4))
    expect(text).toContain('с тарифа «Базовый»')
    expect(text).toContain('на тарифе «Про»')
    expect(text).toContain('без регистрации')
    expect(text).not.toMatch(/PDF с подписью и печатью/)
  })

  it('tips mail does not assume the welcome mail was received', () => {
    expect(stripTags(html(2))).not.toContain('по-прежнему')
  })

  it('isEmailConfirmed: true only for a confirmed address, false on error/throw', async () => {
    const client = (impl: () => unknown) => ({ auth: { admin: { getUserById: vi.fn(impl) } } }) as never
    expect(await isEmailConfirmed(client(async () => ({ data: { user: { email_confirmed_at: '2026-10-15T10:00:00Z' } }, error: null })), 'u')).toBe(true)
    expect(await isEmailConfirmed(client(async () => ({ data: { user: { email_confirmed_at: null } }, error: null })), 'u')).toBe(false)
    expect(await isEmailConfirmed(client(async () => ({ data: { user: null }, error: { message: 'x' } })), 'u')).toBe(false)
    expect(await isEmailConfirmed(client(async () => { throw new Error('net') }), 'u')).toBe(false)
  })

  it('getAuthIdentity: адрес берётся из auth.users, ошибка = не подтверждён и без адреса', async () => {
    const client = (impl: () => unknown) => ({ auth: { admin: { getUserById: vi.fn(impl) } } }) as never
    expect(await getAuthIdentity(client(async () => ({ data: { user: { email: 'real@auth.kz', email_confirmed_at: '2026-10-15T10:00:00Z' } }, error: null })), 'u'))
      .toEqual({ confirmed: true, email: 'real@auth.kz' })
    expect(await getAuthIdentity(client(async () => ({ data: { user: { email: 'real@auth.kz', email_confirmed_at: null } }, error: null })), 'u'))
      .toEqual({ confirmed: false, email: 'real@auth.kz' })
    expect(await getAuthIdentity(client(async () => ({ data: { user: null }, error: { message: 'x' } })), 'u'))
      .toEqual({ confirmed: false, email: null })
    expect(await getAuthIdentity(client(async () => { throw new Error('net') }), 'u'))
      .toEqual({ confirmed: false, email: null })
  })

  it('makeRecipientResolver: auth-адрес главнее profiles.email, кеш, запасной адрес и потолок обращений', async () => {
    const getUserById = vi.fn(async (id: string) =>
      id === 'broken' ? { data: { user: null }, error: { message: 'down' } } : { data: { user: { email: `${id}@auth.kz` } }, error: null })
    const resolve = makeRecipientResolver({ auth: { admin: { getUserById } } } as never, 2)

    expect(await resolve('a', 'attacker@evil.kz')).toBe('a@auth.kz')
    expect(await resolve('a', 'attacker@evil.kz')).toBe('a@auth.kz')
    expect(getUserById).toHaveBeenCalledTimes(1) // второй вызов — из кеша
    expect(await resolve('broken', 'profile@x.kz')).toBe('profile@x.kz') // auth недоступен → запасной
    expect(await resolve('c', 'profile-c@x.kz')).toBe('profile-c@x.kz') // потолок 2 обращений исчерпан
    expect(getUserById).toHaveBeenCalledTimes(2)
    expect(await resolve('d', null)).toBeNull()
  })

  it('sendDrip passes a stable idempotency key and one-click unsubscribe headers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    const send = vi.fn(async () => ({ data: { id: 'e1' }, error: null }))
    const resend = { emails: { send } } as never
    expect(await sendDrip(resend, profile, step(INSTANT_STEP))).toBe(true)
    const [payload, options] = send.mock.calls[0] as unknown as [{ headers: Record<string, string>; to: string }, { idempotencyKey: string }]
    expect(options.idempotencyKey).toBe(dripIdempotencyKey(profile.id, INSTANT_STEP))
    expect(options.idempotencyKey).toBe(`welcome-drip/${profile.id}/1`)
    expect(payload.to).toBe('user@example.com')
    expect(payload.headers['List-Unsubscribe']).toMatch(/^<https:\/\/invoices\.kz\/api\/email\/unsubscribe\?u=/)
    expect(payload.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
  })

  it('sendDrip throws on a Resend error so the caller can roll back the claim', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    const resend = { emails: { send: vi.fn(async () => ({ data: null, error: { message: 'boom' } })) } } as never
    await expect(sendDrip(resend, profile, step(4))).rejects.toThrow('resend: boom')
  })
})

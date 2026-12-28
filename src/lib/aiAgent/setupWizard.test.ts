import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  businessStepComplete, hasWorkingChannel, canLaunch, resumeStep, parseStepParam, canGoNext,
  parseLaunchMode, isDraftAgent, shouldQueueForReview, isMissingColumnError, canUseSetupWizard,
  maxReachableStep, clampStep, launchKnowledgeOk, salonKnowledge,
  MIN_BUSINESS_DESCRIPTION_CHARS, DEFAULT_LAUNCH_MODE,
} from './setupWizard'

const long = 'а'.repeat(MIN_BUSINESS_DESCRIPTION_CHARS)

describe('canUseSetupWizard: кому открыт мастер', () => {
  const PRO = { plan: 'pro', plan_expires_at: new Date(Date.now() + 86_400_000).toISOString() }
  const TESTER = { SALON_SELF_SERVE_ALLOW_EMAILS: 'test@x.kz' }
  function db(profile: Record<string, unknown> | null, email: string | null = null, confirmed = true) {
    return {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }) }),
      auth: { admin: { getUserById: async () => ({ data: { user: email ? { email, email_confirmed_at: confirmed ? '2026-12-01T00:00:00Z' : null } : null }, error: null }) } },
    } as unknown as SupabaseClient
  }

  it('админ: открыт', async () => {
    expect(await canUseSetupWizard(db({ is_admin: true }), 'u1', {})).toBe(true)
  })
  it('тестировщик с Про и подтверждённой почтой из списка: открыт', async () => {
    expect(await canUseSetupWizard(db(PRO, 'Test@x.kz'), 'u1', TESTER)).toBe(true)
  })
  it('неподтверждённая почта: закрыт', async () => {
    expect(await canUseSetupWizard(db(PRO, 'test@x.kz', false), 'u1', TESTER)).toBe(false)
  })
  it('обычный Про: закрыт, даже когда салон открыт всем', async () => {
    expect(await canUseSetupWizard(db(PRO, 'other@x.kz'), 'u1', TESTER)).toBe(false)
    expect(await canUseSetupWizard(db(PRO, 'other@x.kz'), 'u1', { ...TESTER, SALON_SELF_SERVE_PUBLIC: '1' })).toBe(false)
  })
  it('тестировщик без Про: закрыт', async () => {
    expect(await canUseSetupWizard(db({ plan: 'free' }, 'test@x.kz'), 'u1', TESTER)).toBe(false)
    expect(await canUseSetupWizard(db(null, 'test@x.kz'), 'u1', TESTER)).toBe(false)
  })
})

describe('businessStepComplete', () => {
  it('80 символов -- хватает, 79 -- нет', () => {
    expect(businessStepComplete(long, false)).toBe(true)
    expect(businessStepComplete(long.slice(1), false)).toBe(false)
  })
  it('пробелы по краям не считаются', () => {
    expect(businessStepComplete(`   ${long.slice(1)}   `, false)).toBe(false)
  })
  it('с Kaspi Bot описание не обязательно', () => {
    expect(businessStepComplete('', true)).toBe(true)
  })
  it('со связанным салоном описание не обязательно', () => {
    expect(businessStepComplete('', false, true)).toBe(true)
  })
  it('телефон и адрес в описании знанием о бизнесе не считаются', () => {
    const contacts = `Телефон: +77763555177\nАдрес: ${'а'.repeat(100)}`
    expect(businessStepComplete(contacts, false)).toBe(false)
    expect(businessStepComplete(`${contacts}\n${long}`, false)).toBe(true)
  })
})

describe('salonKnowledge', () => {
  it('салон хотя бы с одной услугой', () => {
    expect(salonKnowledge({ services: [{ name: 'Маникюр', price: '6000' }], masters: ['Лариса', 'Аида'] })).toEqual({ services: 1, masters: 2 })
  })
  it('пустые названия не считаются, битые данные дают ноль', () => {
    expect(salonKnowledge({ services: [{ name: ' ' }, null, 'x'], masters: 'нет' })).toEqual({ services: 0, masters: 0 })
    expect(salonKnowledge(null)).toEqual({ services: 0, masters: 0 })
  })
})

describe('каналы и запуск', () => {
  it('без подключений запустить нельзя', () => {
    expect(hasWorkingChannel([])).toBe(false)
    expect(canLaunch([])).toBe(false)
  })
  it('истёкший токен -- не канал', () => {
    expect(canLaunch([{ channel: 'instagram', status: 'token_expired' }])).toBe(false)
  })
  it('чат для сайта считается каналом', () => {
    expect(canLaunch([{ channel: 'website', status: 'active' }])).toBe(true)
  })
})

describe('resumeStep', () => {
  const wa = [{ channel: 'whatsapp', status: 'active' }]
  const base = { name: 'Кофейня', connections: [], description: '', hasKaspiShop: false }
  it('о бизнесе мало: шаг 2, даже если канал уже есть', () => {
    expect(resumeStep(base)).toBe(2)
    expect(resumeStep({ ...base, connections: wa, description: 'кофе' })).toBe(2)
  })
  it('о бизнесе рассказано, канала нет: проверка', () => {
    expect(resumeStep({ ...base, description: long })).toBe(3)
    expect(resumeStep({ ...base, description: 'Телефон: +77771234567', hasSalon: true })).toBe(3)
  })
  it('салон или магазин есть, но шаг «О вас» ещё не сохраняли: шаг 2, иначе телефон и адрес не запишутся', () => {
    expect(resumeStep({ ...base, hasSalon: true })).toBe(2)
    expect(resumeStep({ ...base, hasKaspiShop: true })).toBe(2)
  })
  it('всё есть: сразу запуск', () => {
    expect(resumeStep({ ...base, connections: wa, description: long })).toBe(5)
    expect(resumeStep({ ...base, connections: [{ channel: 'website', status: 'active' }], hasKaspiShop: true })).toBe(5)
  })
})

describe('parseStepParam', () => {
  it('принимает 1..5', () => {
    expect(parseStepParam('1')).toBe(1)
    expect(parseStepParam('5')).toBe(5)
  })
  it('остальное -- null', () => {
    for (const v of ['0', '6', 'x', '2.5', '', null, undefined]) expect(parseStepParam(v as any)).toBeNull()
  })
})

describe('canGoNext', () => {
  const base = { description: '', hasKaspiShop: false, name: 'Кофейня', connections: [] }
  it('шаг «О вас» требует название и знание о бизнесе: описание, Kaspi Bot или салон', () => {
    expect(canGoNext(2, base)).toBe(false)
    expect(canGoNext(2, { ...base, description: long })).toBe(true)
    expect(canGoNext(2, { ...base, hasKaspiShop: true })).toBe(true)
    expect(canGoNext(2, { ...base, hasSalon: true })).toBe(true)
    expect(canGoNext(2, { ...base, hasSalon: true, name: '  ' })).toBe(false)
  })
  it('проверку можно пропустить', () => {
    expect(canGoNext(3, base)).toBe(true)
  })
  it('с каналов дальше только с работающим каналом', () => {
    expect(canGoNext(4, base)).toBe(false)
    expect(canGoNext(4, { ...base, connections: [{ channel: 'telegram', status: 'active' }] })).toBe(true)
  })
  it('с последнего шага «дальше» нет -- там «Запустить»', () => {
    expect(canGoNext(5, base)).toBe(false)
  })
})

describe('режим запуска', () => {
  it('по умолчанию -- отвечать сразу', () => {
    expect(DEFAULT_LAUNCH_MODE).toBe('active')
  })
  it('parseLaunchMode пропускает только два значения', () => {
    expect(parseLaunchMode('active')).toBe('active')
    expect(parseLaunchMode('training')).toBe('training')
    expect(parseLaunchMode('paused')).toBeNull()
    expect(parseLaunchMode(undefined)).toBeNull()
  })
})

describe('isDraftAgent', () => {
  it('колонка есть и пуста -- черновик', () => {
    expect(isDraftAgent({ id: 'a', launched_at: null })).toBe(true)
  })
  it('запущен -- не черновик', () => {
    expect(isDraftAgent({ id: 'a', launched_at: '2026-10-16T10:00:00Z' })).toBe(false)
  })
  it('до миграции колонки нет -- как раньше, не черновик', () => {
    expect(isDraftAgent({ id: 'a' })).toBe(false)
    expect(isDraftAgent(null)).toBe(false)
  })
  it('включён и с рабочим каналом -- уже отвечает клиентам, не черновик (A4)', () => {
    const live = [{ channel: 'whatsapp', status: 'active' }]
    expect(isDraftAgent({ id: 'a', launched_at: null, is_enabled: true }, live)).toBe(false)
    expect(isDraftAgent({ id: 'a', launched_at: null, is_enabled: null }, live)).toBe(false)
  })
  it('выключен (черновик мастера) или канал не работает -- черновик', () => {
    expect(isDraftAgent({ id: 'a', launched_at: null, is_enabled: false }, [{ channel: 'whatsapp', status: 'active' }])).toBe(true)
    expect(isDraftAgent({ id: 'a', launched_at: null, is_enabled: true }, [{ channel: 'instagram', status: 'token_expired' }])).toBe(true)
    expect(isDraftAgent({ id: 'a', launched_at: null, is_enabled: true }, [])).toBe(true)
  })
})

describe('maxReachableStep / clampStep (B10)', () => {
  it('без знания о бизнесе -- не дальше шага 2', () => {
    expect(maxReachableStep({ name: 'Кофейня', description: 'коротко', hasKaspiShop: false })).toBe(2)
    expect(clampStep(5, 2, 1)).toBe(2)
    expect(clampStep(3, 2, 1)).toBe(2)
  })
  it('пустое название тоже держит на шаге 2', () => {
    expect(maxReachableStep({ name: '  ', description: long, hasKaspiShop: false })).toBe(2)
  })
  it('описание, Kaspi Bot или салон -- до запуска', () => {
    expect(maxReachableStep({ name: 'Кофейня', description: long, hasKaspiShop: false })).toBe(5)
    expect(maxReachableStep({ name: 'Кофейня', description: '', hasKaspiShop: true })).toBe(5)
    expect(maxReachableStep({ name: 'Салон', description: '', hasKaspiShop: false, hasSalon: true })).toBe(5)
    expect(clampStep(3, 5, 1)).toBe(3)
  })
  it('назад -- куда угодно; без ?step= -- fallback, тоже прижатый', () => {
    expect(clampStep(1, 5, 5)).toBe(1)
    expect(clampStep(null, 5, 5)).toBe(5)
    expect(clampStep(null, 2, 5)).toBe(2)
  })
})

describe('launchKnowledgeOk (серверный порог запуска, B10)', () => {
  it('80 символов или Kaspi Bot', () => {
    expect(launchKnowledgeOk(long, false)).toBe(true)
    expect(launchKnowledgeOk('коротко', true)).toBe(true)
    expect(launchKnowledgeOk('коротко', false)).toBe(false)
    expect(launchKnowledgeOk(null, false)).toBe(false)
    expect(launchKnowledgeOk('', false, true)).toBe(true)
    expect(launchKnowledgeOk('   ' + 'а'.repeat(MIN_BUSINESS_DESCRIPTION_CHARS - 1) + '   ', false)).toBe(false)
  })
})

describe('shouldQueueForReview', () => {
  it('обучение ставит ответ в очередь', () => {
    expect(shouldQueueForReview('whatsapp', 'training')).toBe(true)
    expect(shouldQueueForReview('telegram', 'training')).toBe(true)
  })
  it('чат для сайта всегда отвечает сразу', () => {
    expect(shouldQueueForReview('website', 'training')).toBe(false)
  })
  it('активный агент не ставит в очередь', () => {
    expect(shouldQueueForReview('whatsapp', 'active')).toBe(false)
  })
})

describe('isMissingColumnError', () => {
  it('PGRST204 при записи', () => {
    expect(isMissingColumnError({ code: 'PGRST204', message: "Could not find the 'launched_at' column of 'ai_agents' in the schema cache" }, 'launched_at')).toBe(true)
  })
  it('42703 при чтении', () => {
    expect(isMissingColumnError({ code: '42703', message: 'column ai_agents.launched_at does not exist' }, 'launched_at')).toBe(true)
  })
  it('другая колонка или другая ошибка -- нет', () => {
    expect(isMissingColumnError({ code: '42703', message: 'column ai_agents.foo does not exist' }, 'launched_at')).toBe(false)
    expect(isMissingColumnError({ code: '23505', message: 'duplicate key' }, 'launched_at')).toBe(false)
    expect(isMissingColumnError(null, 'launched_at')).toBe(false)
  })
})

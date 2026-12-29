import { describe, expect, it } from 'vitest'
import { planExpiryHtml } from './email'
import { KK_REVIEWED, planExpiryLang, planExpiryTexts, type PlanExpiryTextInput } from './texts'

const expiresAt = new Date('2027-01-14T07:56:00Z')
const base: PlanExpiryTextInput = { stage: 'before', plan: 'basic', expiresAt, followOn: null }
const bonus = { kind: 'bonus' as const, until: new Date('2027-01-20T07:00:00Z') }
const trial = { kind: 'trial' as const, until: new Date('2027-01-16T07:00:00Z') }
const STAGES = ['before', 'eve', 'today'] as const

describe('тексты напоминания, ru', () => {
  it('за 3 дня: дословно утверждённый основателем текст (29.12.2026)', () => {
    const t = planExpiryTexts('ru', base)
    expect(t.subject).toBe('Базовый тариф заканчивается 14 января')
    expect(t.paragraphs).toEqual([
      'Здравствуйте!',
      '14 января заканчивается ваш тариф Базовый на invoices.kz. Чтобы пользоваться им без перерыва, продлите его заранее: оставшиеся дни не сгорят.',
      'Счета и документы останутся в кабинете, даже если вы не продлите.',
    ])
    expect(t.button).toBe('Продлить тариф')
  })
  it('за 3 дня, Про', () => {
    const t = planExpiryTexts('ru', { ...base, plan: 'pro' })
    expect(t.subject).toBe('Тариф Про заканчивается 14 января')
    expect(t.paragraphs[1]).toContain('14 января заканчивается ваш тариф Про на invoices.kz.')
  })
  it('в день окончания: со временем по Алматы', () => {
    const t = planExpiryTexts('ru', { ...base, stage: 'today' })
    expect(t.subject).toBe('Базовый тариф заканчивается сегодня')
    expect(t.paragraphs[1]).toBe('Сегодня, 14 января, в 12:56 заканчивается ваш тариф Базовый на invoices.kz. Чтобы пользоваться им без перерыва, продлите его до этого времени.')
    expect(t.bellTitle).toBe('Базовый тариф заканчивается сегодня, 14 января')
    expect(t.bellBody).toContain('Тариф действует до 12:56.')
  })
  it('накануне, когда тариф кончается до утреннего прогона: завтра, с датой и временем', () => {
    const t = planExpiryTexts('ru', { ...base, stage: 'eve', expiresAt: new Date('2027-01-14T03:30:00Z') })
    expect(t.subject).toBe('Базовый тариф заканчивается завтра, 14 января')
    expect(t.paragraphs[1]).toBe('Завтра, 14 января, в 08:30 заканчивается ваш тариф Базовый на invoices.kz. Чтобы пользоваться им без перерыва, продлите его до этого времени.')
    expect(t.bellTitle).toBe('Базовый тариф заканчивается завтра, 14 января')
    expect(t.bellBody).toBe('Тариф действует до 08:30 14 января. Чтобы пользоваться им без перерыва, продлите его до этого времени.')
  })
  it('дальше идёт бонус: у Про останется Базовый, Базовый не прервётся', () => {
    expect(planExpiryTexts('ru', { ...base, plan: 'pro', followOn: bonus }).paragraphs[1]).toBe(
      '14 января заканчивается ваш оплаченный тариф Про на invoices.kz. После этого до 20 января у вас будет Базовый за счёт бонусных дней. Чтобы пользоваться Про без перерыва, продлите его заранее: оставшиеся дни не сгорят.')
    const b = planExpiryTexts('ru', { ...base, stage: 'today', followOn: bonus })
    expect(b.paragraphs[1]).toBe(
      'Сегодня, 14 января, в 12:56 заканчивается ваш оплаченный тариф Базовый на invoices.kz. После этого до 20 января он продолжит работать за счёт бонусных дней. Чтобы Базовый остался и дальше, продлите тариф.')
    expect(b.paragraphs[1]).not.toContain('без перерыва')
  })
  // Оба абзаца дословно от основателя (29.12.2026): у Про страница КП, АВР и накладных без тарифа закрыта.
  for (const stage of STAGES) for (const followOn of [null, bonus, trial]) {
    it(`последний абзац, этап ${stage}, дальше ${followOn?.kind ?? 'ничего'}: у Про и Базового свой`, () => {
      const last = (plan: 'basic' | 'pro') => planExpiryTexts('ru', { stage, plan, expiresAt, followOn }).paragraphs.slice(2)
      expect(last('pro')).toEqual(['Счета останутся в кабинете, даже если вы не продлите. КП, АВР и накладные тоже сохранятся, открыть их можно будет после продления.'])
      expect(last('basic')).toEqual(['Счета и документы останутся в кабинете, даже если вы не продлите.'])
    })
  }
  it('дальше идёт пробный', () => {
    expect(planExpiryTexts('ru', { ...base, followOn: trial }).paragraphs[1]).toContain('до 16 января он продолжит работать за счёт пробного периода')
  })
})

describe('казахский', () => {
  it('не вычитан: даже kk-пользователю уходит русский', () => {
    expect(KK_REVIEWED).toBe(false)
    expect(planExpiryLang('kk')).toBe('ru')
    expect(planExpiryLang(null)).toBe('ru')
  })
  it('черновик собирается', () => {
    const t = planExpiryTexts('kk', { ...base, followOn: bonus })
    expect(t.subject).toBe('Базалық тариф 14 қаңтарда аяқталады')
    expect(t.paragraphs[1]).toContain('20 қаңтарға дейін')
  })
  it('черновик: у Про свой последний абзац на каждом этапе', () => {
    for (const stage of STAGES) for (const followOn of [null, bonus, trial]) {
      const last = (plan: 'basic' | 'pro') => planExpiryTexts('kk', { stage, plan, expiresAt, followOn }).paragraphs.slice(2)
      expect(last('pro')).toEqual(['Тарифті ұзартпасаңыз да, шоттар кабинетте қалады. КҰ, ОЖА және жүкқұжаттар да сақталады, оларды тарифті ұзартқаннан кейін ашуға болады.'])
      expect(last('basic')).toEqual(['Тарифті ұзартпасаңыз да, шоттар мен құжаттар кабинетте қалады.'])
    }
  })
})

it('ни в одном варианте нет тире и пустых подстановок', () => {
  for (const lang of ['ru', 'kk'] as const) for (const plan of ['basic', 'pro'] as const)
    for (const stage of STAGES) for (const followOn of [null, bonus, trial]) {
      const text = JSON.stringify(planExpiryTexts(lang, { stage, plan, expiresAt, followOn }))
      expect(text).not.toMatch(/[—–]|undefined|null|NaN| {2}/)
    }
})

it('кнопка письма ведёт на /upgrade', () => {
  const html = planExpiryHtml(planExpiryTexts('ru', base), 'ru')
  expect(html).toMatch(/<a href="https:\/\/invoices\.kz\/upgrade\?[^"]*"[^>]*>Продлить тариф<\/a>/)
  expect(html).toContain('https://invoices.kz/profile/notifications')
})

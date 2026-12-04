import { describe, expect, it } from 'vitest'
import {
  changePercent, chartUnit, counterpartyBalances, daysBetween, formatCompact, formatTenge, plural, totalOf,
  type CounterpartyEntry,
} from './desk'

const R = '1210'
const e = (period: string, amount: string, dr: string, cr: string, drCp: string | null, crCp: string | null): CounterpartyEntry =>
  ({ period, amount, accountDrId: dr, accountCrId: cr, drCounterpartyId: drCp, crCounterpartyId: crCp })

describe('daysBetween', () => {
  it('считает календарные дни через границу месяца и года', () => {
    expect(daysBetween('2026-11-30', '2026-12-04')).toBe(4)
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1)
    expect(daysBetween('2026-12-04', '2026-12-04')).toBe(0)
  })
})

describe('counterpartyBalances', () => {
  it('долг покупателя растёт по дебету 1210, оплата гасит самые старые документы', () => {
    const rows = counterpartyBalances([
      e('2026-09-01', '1000.00', R, '6010', 'a', null),
      e('2026-10-15', '500.00', R, '6010', 'a', null),
      e('2026-11-20', '300.00', R, '3130', 'a', null),
      e('2026-11-25', '1200.00', '1030', R, null, 'a'), // оплата закрыла сентябрь и 200 из октября
    ], R, 'dr', '2026-12-04')
    expect(rows).toEqual([{ counterpartyId: 'a', balance: '600.00', oldestOpen: '2026-10-15', aged: '300.00', lastDate: '2026-11-20' }])
  })

  it('не берёт проводки после даты и пропускает нулевые и авансовые сальдо', () => {
    const rows = counterpartyBalances([
      e('2026-09-01', '100.00', R, '6010', 'a', null),
      e('2026-09-02', '100.00', '1030', R, null, 'a'),
      e('2026-09-03', '50.00', '1030', R, null, 'b'),
      e('2026-12-10', '999.00', R, '6010', 'c', null),
    ], R, 'dr', '2026-12-04')
    expect(rows).toEqual([])
  })

  it('кредиторка растёт по кредиту 3310 и сортируется по сумме', () => {
    const rows = counterpartyBalances([
      e('2026-11-01', '100.00', '1330', '3310', null, 's1'),
      e('2026-11-02', '900.00', '1330', '3310', null, 's2'),
      e('2026-11-03', '16.00', '1420', '3310', null, 's1'),
    ], '3310', 'cr', '2026-12-04')
    expect(rows.map((r) => [r.counterpartyId, r.balance, r.aged])).toEqual([['s2', '900.00', '900.00'], ['s1', '116.00', '116.00']])
    expect(totalOf(rows, 'balance')).toBe('1016.00')
  })

  it('документ ровно 30 дней назад ещё не считается давним', () => {
    const rows = counterpartyBalances([e('2026-11-04', '10.00', R, '6010', 'a', null)], R, 'dr', '2026-12-04')
    expect(rows[0].aged).toBe('0.00')
  })
})

describe('форматирование', () => {
  it('formatTenge округляет до тенге и держит неразрывный пробел перед ₸', () => {
    expect(formatTenge('18852200.40', 'ru')).toBe('18 852 200 ₸')
    expect(formatTenge('0.50', 'ru')).toBe('1 ₸')
    expect(formatTenge('-1234.49', 'en')).toBe('-1,234 ₸')
  })

  it('chartUnit и formatCompact', () => {
    expect(chartUnit(['564300.00', '999999.99'])).toBe('thousand')
    expect(chartUnit(['564300.00', '32506900.00'])).toBe('mln')
    expect(formatCompact('32506900.00', 'mln', 'ru')).toBe('32,5')
    expect(formatCompact('32506900.00', 'mln', 'en')).toBe('32.5')
    expect(formatCompact('564300.00', 'thousand', 'ru')).toBe('564')
  })

  it('changePercent', () => {
    expect(changePercent('27947500.00', '32506900.00')).toBe(16)
    expect(changePercent('0.00', '5.00')).toBeNull()
    expect(changePercent('100.00', '50.00')).toBe(-50)
  })

  it('plural по-русски, по-английски и по-казахски', () => {
    const ru = ['вопрос', 'вопроса', 'вопросов']
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map((n) => plural(n, 'ru', ru))).toEqual(
      ['вопрос', 'вопроса', 'вопросов', 'вопросов', 'вопросов', 'вопрос', 'вопроса', 'вопросов', 'вопросов'],
    )
    expect(plural(1, 'en', ['question', 'questions'])).toBe('question')
    expect(plural(3, 'en', ['question', 'questions'])).toBe('questions')
    expect(plural(3, 'kk', ['сұрақ'])).toBe('сұрақ')
  })
})

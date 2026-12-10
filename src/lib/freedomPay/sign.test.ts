import { describe, expect, it } from 'vitest'
import { parseFlatXml, scriptNameFromUrl, signParams, verifySignature } from './sign'

describe('signParams', () => {
  it('совпадает с примером из документации Freedom Pay', () => {
    const params = {
      pg_merchant_id: '12345',
      pg_amount: '100',
      pg_currency: 'KZT',
      pg_description: 'Order #1001',
      pg_order_id: 'order_1001',
      pg_salt: 'a1b2c3d4',
    }
    expect(signParams('init_payment.php', params, 'test_secret_key')).toBe('b9ad75871668ca040f80f5f6b530e6ed')
  })

  it('не учитывает pg_sig и порядок ключей в объекте', () => {
    const a = { pg_b: '2', pg_a: '1', pg_salt: 's' }
    const b = { pg_salt: 's', pg_a: '1', pg_b: '2', pg_sig: 'whatever' }
    expect(signParams('result', a, 'k')).toBe(signParams('result', b, 'k'))
  })

  it('свои параметры без pg_ входят в подпись', () => {
    const base = { pg_a: '1', pg_salt: 's' }
    expect(signParams('x', { ...base, uid: '7' }, 'k')).not.toBe(signParams('x', base, 'k'))
  })
})

describe('verifySignature', () => {
  const params: Record<string, string> = { pg_order_id: 'o1', pg_result: '1', pg_salt: 'abc' }
  it('принимает верную подпись и отвергает чужую или пустую', () => {
    const sig = signParams('result', params, 'secret')
    expect(verifySignature('result', { ...params, pg_sig: sig }, 'secret')).toBe(true)
    expect(verifySignature('result', { ...params, pg_sig: sig }, 'other')).toBe(false)
    expect(verifySignature('result', { ...params, pg_sig: 'deadbeef' }, 'secret')).toBe(false)
    expect(verifySignature('result', params, 'secret')).toBe(false)
    expect(verifySignature('result', { ...params, pg_sig: sig }, '')).toBe(false)
  })
  it('изменённая сумма ломает подпись', () => {
    const p = { ...params, pg_amount: '5990' }
    const sig = signParams('result', p, 'secret')
    expect(verifySignature('result', { ...p, pg_amount: '1', pg_sig: sig }, 'secret')).toBe(false)
  })
  it('имя скрипта входит в подпись', () => {
    const sig = signParams('result', params, 'secret')
    expect(verifySignature('init_payment.php', { ...params, pg_sig: sig }, 'secret')).toBe(false)
  })
})

describe('scriptNameFromUrl', () => {
  it('берёт последний сегмент пути', () => {
    expect(scriptNameFromUrl('https://invoices.kz/api/payment/card/result')).toBe('result')
    expect(scriptNameFromUrl('https://api.freedompay.kz/init_payment.php?x=1')).toBe('init_payment.php')
    expect(scriptNameFromUrl('https://invoices.kz/api/payment/card/result/')).toBe('')
    expect(scriptNameFromUrl('https://invoices.kz')).toBe('')
  })
})

describe('parseFlatXml', () => {
  it('разбирает ответ init_payment', () => {
    const xml = '<?xml version="1.0" encoding="utf-8"?><response><pg_status>ok</pg_status><pg_payment_id>9876</pg_payment_id><pg_redirect_url>https://x/pay?a=1&amp;b=2</pg_redirect_url><pg_salt>s</pg_salt><pg_sig>abc</pg_sig></response>'
    expect(parseFlatXml(xml)).toEqual({
      pg_status: 'ok', pg_payment_id: '9876', pg_redirect_url: 'https://x/pay?a=1&b=2', pg_salt: 's', pg_sig: 'abc',
    })
  })
  it('разбирает ошибку и CDATA', () => {
    const xml = '<response><pg_status>error</pg_status><pg_error_code>9998</pg_error_code><pg_error_description><![CDATA[Bad <sig>]]></pg_error_description></response>'
    expect(parseFlatXml(xml)).toMatchObject({ pg_status: 'error', pg_error_code: '9998', pg_error_description: 'Bad <sig>' })
  })
})

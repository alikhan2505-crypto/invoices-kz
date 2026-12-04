import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crmErrorCode, crmErrorResponse } from './errors'

describe('crmErrorCode', () => {
  it('reads only a leading CRM code', () => {
    expect(crmErrorCode('CRM_BAD_LINE: line 2: x')).toBe('CRM_BAD_LINE')
    expect(crmErrorCode('CRM_QTY')).toBe('CRM_QTY')
    expect(crmErrorCode('error CRM_QTY')).toBeNull()
    expect(crmErrorCode('permission denied')).toBeNull()
  })
})

describe('crmErrorResponse', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { vi.restoreAllMocks() })

  it.each([
    ['CRM_PERIOD_LOCKED', 423, 'period_locked', false],
    ['CRM_NEGATIVE_STOCK', 422, 'negative_stock', true],
    ['CRM_SUBCONTO', 422, 'invalid_movements', true],
    ['CRM_QTY', 422, 'invalid_movements', true],
    ['CRM_BAD_MOVEMENT', 422, 'invalid_movements', true],
    ['CRM_EMPTY_MOVEMENTS', 422, 'invalid_movements', true],
    ['CRM_BAD_HASH', 422, 'invalid_movements', true],
    ['CRM_DOC_NOT_FOUND', 404, 'not_found', false],
    ['CRM_DOC_DELETED', 409, 'deleted', false],
    ['CRM_DOC_IMMUTABLE', 409, 'immutable', false],
    ['CRM_FORBIDDEN', 403, 'forbidden', false],
  ])('%s', (code, status, error, withMessage) => {
    const message = `${code}: details`
    expect(crmErrorResponse(message, 'doc-1')).toEqual({ status, body: withMessage ? { error, message } : { error } })
    expect(console.error).not.toHaveBeenCalled()
  })

  it.each(['deadlock detected', 'CRM_SOMETHING_NEW: x', 'constructor'])('hides an unexpected error: %s', (message) => {
    expect(crmErrorResponse(message, 'doc-1')).toEqual({ status: 500, body: { error: 'internal' } })
    expect(console.error).toHaveBeenCalledWith('crm: posting failed for document', 'doc-1', ':', message)
  })
})

// src/lib/crm/server/errors.ts
// Коды ошибок SQL (план, раздел 2.2) → ответы HTTP (раздел 2.8). Модуль не создаёт клиентов
// Supabase и годится и для сервера, и для браузера: клиент разбирает им ошибки прямых RPC.

export interface HttpResult {
  status: number
  body: Record<string, unknown>
}

/** 'CRM_PERIOD_LOCKED: ...' → 'CRM_PERIOD_LOCKED'; чужая ошибка → null. */
export function crmErrorCode(message: string): string | null {
  return /^CRM_[A-Z_]+/.exec(message)?.[0] ?? null
}

const MAP: Record<string, { status: number; error: string; withMessage?: boolean }> = {
  CRM_PERIOD_LOCKED: { status: 423, error: 'period_locked' },
  CRM_NEGATIVE_STOCK: { status: 422, error: 'negative_stock', withMessage: true },
  CRM_SUBCONTO: { status: 422, error: 'invalid_movements', withMessage: true },
  CRM_QTY: { status: 422, error: 'invalid_movements', withMessage: true },
  CRM_BAD_MOVEMENT: { status: 422, error: 'invalid_movements', withMessage: true },
  CRM_EMPTY_MOVEMENTS: { status: 422, error: 'invalid_movements', withMessage: true },
  CRM_BAD_HASH: { status: 422, error: 'invalid_movements', withMessage: true },
  CRM_DOC_NOT_FOUND: { status: 404, error: 'not_found' },
  CRM_DOC_DELETED: { status: 409, error: 'deleted' },
  CRM_DOC_IMMUTABLE: { status: 409, error: 'immutable' },
  CRM_FORBIDDEN: { status: 403, error: 'forbidden' },
}

/** Ошибка RPC → ответ. Незнакомая ошибка уходит в лог с id документа и становится 500 internal. */
export function crmErrorResponse(message: string, docId: string): HttpResult {
  const code = crmErrorCode(message)
  const known = code !== null && Object.hasOwn(MAP, code) ? MAP[code] : null
  if (!known) {
    console.error('crm: posting failed for document', docId, ':', message)
    return { status: 500, body: { error: 'internal' } }
  }
  return {
    status: known.status,
    body: known.withMessage ? { error: known.error, message } : { error: known.error },
  }
}

// src/lib/crm/server/postDocument.ts
// Проведение и отмена проведения (план, раздел 2.8). Чистые от Next функции: маршрут только
// разбирает запрос. Окончательное решение всегда за RPC под блокировкой организации: она ещё раз
// проверяет роль, версию, период, аналитики и остатки.

import type { SupabaseClient } from '@supabase/supabase-js'
import { buildPostings, toRpcMovements } from '../posting/buildPostings'
import { movementsHash } from '../posting/hash'
import { crmErrorResponse, type HttpResult } from './errors'
import { loadPostingInput } from './loadPostingInput'
import { LEDGER_WRITE, activeRoles, hasAnyRole } from './membership'

export interface PostDeps {
  admin: SupabaseClient
}

interface RpcResult {
  result: 'posted' | 'unchanged' | 'stale' | 'stale_stock' | 'unposted'
  version: number
  status: string
  movements_hash: string | null
}

/** Сколько раз пересчитать себестоимость, если остатки меняются прямо во время проведения. */
const MAX_ATTEMPTS = 3

const NOT_FOUND: HttpResult = { status: 404, body: { error: 'not_found' } }
const FORBIDDEN: HttpResult = { status: 403, body: { error: 'forbidden' } }

const stale = (version: number, status: string, hash: string | null): HttpResult => ({
  status: 409,
  body: { error: 'stale', version, status, movementsHash: hash },
})

/** Не участнику отвечаем как на несуществующий документ, чтобы не выдать, что он есть. */
async function checkAccess(deps: PostDeps, orgId: string, userId: string): Promise<HttpResult | null> {
  const roles = await activeRoles(deps.admin, orgId, userId)
  if (!roles) return NOT_FOUND
  return hasAnyRole(roles, LEDGER_WRITE) ? null : FORBIDDEN
}

interface PostRequest {
  docId: string
  userId: string
  expectedVersion: number
  clientHash: string | null
}

export async function runPost(deps: PostDeps, a: PostRequest): Promise<HttpResult> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await tryPost(deps, a)
    if (result !== 'stale_stock') return result
  }
  return { status: 409, body: { error: 'stock_changed' } }
}

/**
 * Одна попытка. Остатки читаются до блокировки организации, а RPC уже под ней сверяет их с
 * текущими: 'stale_stock' значит, что между чтением и блокировкой кто-то провёл документ по той же
 * позиции, и себестоимость нужно посчитать заново.
 */
async function tryPost(deps: PostDeps, a: PostRequest): Promise<HttpResult | 'stale_stock'> {
  const input = await loadPostingInput(deps.admin, a.docId)
  if (!input) return NOT_FOUND
  const denied = await checkAccess(deps, input.orgId, a.userId)
  if (denied) return denied

  if (input.version !== a.expectedVersion) {
    // Двойной клик: документ уже проведён ровно с тем хешем, который видел человек.
    if (input.status === 'posted' && a.clientHash !== null && a.clientHash === input.movementsHash) {
      return {
        status: 200,
        body: {
          result: 'unchanged',
          version: input.version,
          movementsHash: input.movementsHash,
          matchesClient: true,
          movements: [],
        },
      }
    }
    return stale(input.version, input.status, input.movementsHash)
  }

  const built = buildPostings(input.doc, input.lines, input.ctx)
  if (!built.ok) return { status: 422, body: { error: 'invalid_document', issues: built.issues } }

  const hash = await movementsHash(built.movements)
  const { data, error } = await deps.admin.rpc('crm_apply_posting', {
    p_doc_id: a.docId,
    p_expected_version: a.expectedVersion,
    p_movements: toRpcMovements(built.movements),
    p_movements_hash: hash,
    p_actor_user_id: a.userId,
    p_template_version: built.templateVersion,
    p_stock: input.stock && input.stock.map((b) => ({
      account_code: b.accountCode,
      item_id: b.itemId,
      warehouse_id: b.warehouseId,
      qty: b.qty,
      amount: b.amount,
    })),
  })
  if (error) return crmErrorResponse(error.message, a.docId)

  const r = data as RpcResult
  if (r.result === 'stale_stock') return 'stale_stock'
  if (r.result === 'stale') return stale(r.version, r.status, r.movements_hash)
  return {
    status: 200,
    body: {
      result: r.result,
      version: r.version,
      movementsHash: hash,
      matchesClient: a.clientHash === null ? null : a.clientHash === hash,
      movements: built.movements,
    },
  }
}

export async function runUnpost(
  deps: PostDeps,
  a: { docId: string; userId: string; expectedVersion: number },
): Promise<HttpResult> {
  const { data: doc, error: readError } = await deps.admin
    .from('crm_documents')
    .select('org_id')
    .eq('id', a.docId)
    .maybeSingle()
  if (readError) throw new Error(readError.message)
  if (!doc) return NOT_FOUND
  const denied = await checkAccess(deps, doc.org_id as string, a.userId)
  if (denied) return denied

  const { data, error } = await deps.admin.rpc('crm_unpost', {
    p_doc_id: a.docId,
    p_expected_version: a.expectedVersion,
    p_actor_user_id: a.userId,
  })
  if (error) return crmErrorResponse(error.message, a.docId)

  const r = data as RpcResult
  if (r.result === 'stale') return stale(r.version, r.status, r.movements_hash)
  return { status: 200, body: { result: r.result, version: r.version, status: r.status } }
}

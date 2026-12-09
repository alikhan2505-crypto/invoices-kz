// src/lib/crm/docStock.ts
// «Было → движение → стало» по позициям проведённого документа. «Было» = остаток на момент
// проведения: движения документов, проведённых раньше этого. От этого остатка сервер и считал
// себестоимость по скользящей средней, поэтому цифры на экране объясняют проводку.

import { D, toAmount, toQty } from './money'

/** Запись книги по количественному счёту (1310/1320/1330): у неё заполнена сторона с позицией. */
export interface ItemEntry {
  recorderId: string
  qty: string | null
  amount: string
  drItemId: string | null
  drWarehouseId: string | null
  crItemId: string | null
  crWarehouseId: string | null
}

export interface StockLine {
  itemId: string
  warehouseId: string
  beforeQty: string
  beforeAmount: string
  /** со знаком: приход > 0, расход < 0 */
  moveQty: string
  moveAmount: string
  afterQty: string
  afterAmount: string
  /** цена единицы движения, 2 знака; null, если количество нулевое */
  unitCost: string | null
}

/** Записи других документов, проведённых раньше этого (по времени проведения). */
export function entriesBefore<T extends { recorderId: string }>(
  entries: readonly T[],
  postedAt: ReadonlyMap<string, string>,
  docId: string,
  docPostedAt: string,
): T[] {
  const mine = Date.parse(docPostedAt)
  return entries.filter((e) => {
    if (e.recorderId === docId) return false
    const at = postedAt.get(e.recorderId)
    return at !== undefined && Date.parse(at) < mine
  })
}

type Acc = { qty: InstanceType<typeof D>; amount: InstanceType<typeof D> }

function add(map: Map<string, Acc>, key: string, qty: string | null, amount: string, sign: 1 | -1) {
  const v = map.get(key) ?? { qty: new D(0), amount: new D(0) }
  map.set(key, {
    qty: v.qty.plus(new D(qty ?? 0).times(sign)),
    amount: v.amount.plus(new D(amount).times(sign)),
  })
}

const keyOf = (item: string, wh: string | null) => `${item}|${wh ?? ''}`

/**
 * Строки по каждой паре «позиция, склад», которую затронул документ, в порядке его проводок.
 * before: записи более ранних документов (см. entriesBefore); movements: проводки самого документа.
 */
export function documentStock(before: readonly ItemEntry[], movements: readonly ItemEntry[]): StockLine[] {
  const was = new Map<string, Acc>()
  for (const e of before) {
    if (e.drItemId) add(was, keyOf(e.drItemId, e.drWarehouseId), e.qty, e.amount, 1)
    if (e.crItemId) add(was, keyOf(e.crItemId, e.crWarehouseId), e.qty, e.amount, -1)
  }
  const move = new Map<string, Acc>()
  const order: string[] = []
  const touch = (key: string) => {
    if (!move.has(key)) order.push(key)
  }
  for (const m of movements) {
    if (m.drItemId) {
      const k = keyOf(m.drItemId, m.drWarehouseId)
      touch(k)
      add(move, k, m.qty, m.amount, 1)
    }
    if (m.crItemId) {
      const k = keyOf(m.crItemId, m.crWarehouseId)
      touch(k)
      add(move, k, m.qty, m.amount, -1)
    }
  }
  return order.map((k) => {
    const [itemId, warehouseId] = k.split('|')
    const b = was.get(k) ?? { qty: new D(0), amount: new D(0) }
    const mv = move.get(k)!
    return {
      itemId,
      warehouseId,
      beforeQty: toQty(b.qty),
      beforeAmount: toAmount(b.amount),
      moveQty: toQty(mv.qty),
      moveAmount: toAmount(mv.amount),
      afterQty: toQty(b.qty.plus(mv.qty)),
      afterAmount: toAmount(b.amount.plus(mv.amount)),
      unitCost: mv.qty.isZero() ? null : toAmount(mv.amount.abs().div(mv.qty.abs())),
    }
  })
}

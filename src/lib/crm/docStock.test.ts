import { describe, expect, it } from 'vitest'
import { documentStock, entriesBefore, type ItemEntry } from './docStock'

const inn = (recorderId: string, item: string, qty: string, amount: string): ItemEntry =>
  ({ recorderId, qty, amount, drItemId: item, drWarehouseId: 'w', crItemId: null, crWarehouseId: null })
const out = (recorderId: string, item: string, qty: string, amount: string): ItemEntry =>
  ({ recorderId, qty, amount, drItemId: null, drWarehouseId: null, crItemId: item, crWarehouseId: 'w' })

describe('entriesBefore', () => {
  it('берёт только документы, проведённые раньше, и не берёт сам документ', () => {
    const posted = new Map([['a', '2026-11-01T10:00:00Z'], ['b', '2026-11-02T10:00:00Z'], ['doc', '2026-11-03T10:00:00Z'], ['c', '2026-11-04T10:00:00Z']])
    const rows = [inn('a', 'x', '1', '1'), inn('b', 'x', '1', '1'), inn('doc', 'x', '1', '1'), inn('c', 'x', '1', '1'), inn('draft', 'x', '1', '1')]
    expect(entriesBefore(rows, posted, 'doc', '2026-11-03T10:00:00Z').map((r) => r.recorderId)).toEqual(['a', 'b'])
  })
})

describe('documentStock', () => {
  it('реализация: было, списано по средней, осталось', () => {
    const before = [inn('r1', 'x', '100.000', '3800.00'), inn('r2', 'x', '100.000', '4200.00'), out('s1', 'x', '50.000', '2000.00')]
    const lines = documentStock(before, [out('doc', 'x', '30.000', '1200.00')])
    expect(lines).toEqual([{
      itemId: 'x', warehouseId: 'w',
      beforeQty: '150.000', beforeAmount: '6000.00',
      moveQty: '-30.000', moveAmount: '-1200.00',
      afterQty: '120.000', afterAmount: '4800.00',
      unitCost: '40.00',
    }])
  })

  it('поступление новой позиции: было ноль, порядок строк как в документе', () => {
    const lines = documentStock([inn('r1', 'y', '5.000', '50.00')], [inn('doc', 'z', '2.000', '30.00'), inn('doc', 'y', '1.000', '12.00')])
    expect(lines.map((l) => [l.itemId, l.beforeQty, l.moveQty, l.afterQty, l.unitCost])).toEqual([
      ['z', '0.000', '2.000', '2.000', '15.00'],
      ['y', '5.000', '1.000', '6.000', '12.00'],
    ])
  })

  it('две строки одной позиции складываются', () => {
    const lines = documentStock([inn('r', 'x', '10.000', '100.00')], [out('doc', 'x', '2.000', '20.00'), out('doc', 'x', '3.000', '30.00')])
    expect(lines).toHaveLength(1)
    expect(lines[0].afterQty).toBe('5.000')
    expect(lines[0].unitCost).toBe('10.00')
  })
})

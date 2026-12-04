// src/lib/crm/kgdRisk.ts
// Полоса риска КГД на карточке контрагента (план, раздел 2.6). Неизвестное не выдаётся за
// «чисто»: если реестр не ответил хотя бы на один вопрос и явных проблем нет, полоса 'unknown'.

import type { BinLookupResult } from '@/lib/binLookup'

export type KgdBand = 'clean' | 'warning' | 'critical' | 'unknown'
export type KgdFlag = 'unreliable' | 'liquidating' | 'arrear'

export interface KgdRisk {
  band: KgdBand
  flags: KgdFlag[]
  totalArrear: number | null
  checkedAt: string
}

const BANDS: readonly KgdBand[] = ['clean', 'warning', 'critical', 'unknown']
const FLAGS: readonly KgdFlag[] = ['unreliable', 'liquidating', 'arrear']

export function kgdRiskFromLookup(
  c: Pick<BinLookupResult, 'isUnreliable' | 'isLiquidating' | 'totalArrear'>,
  checkedAt: string,
): KgdRisk {
  const flags: KgdFlag[] = []
  if (c.isUnreliable === true) flags.push('unreliable')
  if (c.isLiquidating === true) flags.push('liquidating')
  if (c.totalArrear !== null && c.totalArrear > 0) flags.push('arrear')

  let band: KgdBand
  if (flags.includes('unreliable') || flags.includes('liquidating')) band = 'critical'
  else if (flags.includes('arrear')) band = 'warning'
  else if (c.isUnreliable === null || c.isLiquidating === null || c.totalArrear === null) band = 'unknown'
  else band = 'clean'

  return { band, flags, totalArrear: c.totalArrear, checkedAt }
}

/** Чтение jsonb из базы: всё, что не похоже на KgdRisk, становится null. */
export function parseKgdRisk(v: unknown): KgdRisk | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (!BANDS.includes(o.band as KgdBand)) return null
  if (!Array.isArray(o.flags) || !o.flags.every((f) => FLAGS.includes(f as KgdFlag))) return null
  if (o.totalArrear !== null && (typeof o.totalArrear !== 'number' || !Number.isFinite(o.totalArrear))) return null
  if (typeof o.checkedAt !== 'string' || Number.isNaN(Date.parse(o.checkedAt))) return null
  return {
    band: o.band as KgdBand,
    flags: o.flags as KgdFlag[],
    totalArrear: o.totalArrear as number | null,
    checkedAt: o.checkedAt,
  }
}

// src/lib/crm/client/types.ts
// Строки таблиц CRM для браузера (план, раздел 2.3) в camelCase. Суммы и количества всегда
// строки: numeric(19,2) не помещается в Number без потери тиынов.

import type { KgdRisk } from '../kgdRisk'
import type { ItemKind, StockAccountCode, SubcontoKind, VatMode, VatRateCode } from '../types'

export type CrmRole = 'owner' | 'admin' | 'accountant' | 'hr' | 'sales' | 'production' | 'approver' | 'viewer'
export type DocStatus = 'draft' | 'posted' | 'marked_deleted'
export type CounterpartyKind = 'legal' | 'ip' | 'person' | 'foreign'

export interface CrmOrg {
  id: string
  name: string
  bin: string | null
  kind: 'TOO' | 'IP' | 'AO' | 'OTHER'
  vatPayer: boolean
}

export interface CrmAccount {
  id: string
  code: string
  nameRu: string
  nameKk: string
  nameEn: string
  kind: 'A' | 'P' | 'AP'
  isQuantitative: boolean
  isTechnical: boolean
  subconto: SubcontoKind[]
}

export interface CrmCounterparty {
  id: string
  kind: CounterpartyKind
  name: string
  binIin: string | null
  country: string
  foreignTaxId: string | null
  isResident: boolean
  vatPayer: boolean | null
  address: string | null
  director: string | null
  kgdRisk: KgdRisk | null
  kgdCheckedAt: string | null
}

export interface NewCounterparty {
  kind: CounterpartyKind
  name: string
  binIin: string | null
  country: string
  foreignTaxId: string | null
  isResident: boolean
  vatPayer: boolean | null
  address: string | null
  director: string | null
  kgdRisk: KgdRisk | null
}

export interface CrmUnit {
  id: string
  code: string
  nameRu: string
  nameKk: string
  nameEn: string
}

export interface CrmItem {
  id: string
  kind: ItemKind
  name: string
  sku: string | null
  unitId: string | null
  stockAccountCode: StockAccountCode
  vatRateCode: VatRateCode
}

export type NewItem = Omit<CrmItem, 'id'>

export interface CrmWarehouse {
  id: string
  name: string
  isDefault: boolean
}

export interface CrmDocument {
  id: string
  orgId: string
  /** В 1а экраны умеют opening_balance, receipt и sale; прочие виды показываются в журнале как есть. */
  docType: string
  number: string | null
  docDate: string
  period: string
  status: DocStatus
  counterpartyId: string | null
  warehouseId: string | null
  vatMode: VatMode
  amount: string
  vatAmount: string
  comment: string | null
  postedAt: string | null
  version: number
  movementsHash: string | null
  /** для вкладки «История»; есть у документов, прочитанных из базы */
  createdAt?: string
  createdBy?: string | null
  postedBy?: string | null
}

export interface CrmDocumentLine {
  lineNo: number
  itemId: string | null
  unitId: string | null
  accountId: string | null
  side: 'dr' | 'cr' | null
  counterpartyId: string | null
  qty: string | null
  price: string | null
  amount: string
  vatRateCode: VatRateCode
  vatAmount: string
}

/** Движение для расшифровки ОСВ: с документом-регистратором. */
export interface CrmGlEntryRow {
  id: string
  recorderId: string
  lineNo: number
  period: string
  accountDrId: string
  accountCrId: string
  amount: string
  qty: string | null
  ruleId: string
  sourceLineNo: number | null
  drCounterpartyId: string | null
  drItemId: string | null
  drWarehouseId: string | null
  crCounterpartyId: string | null
  crItemId: string | null
  crWarehouseId: string | null
}

export interface DraftHeader {
  docType: 'opening_balance' | 'receipt' | 'sale'
  docDate: string
  counterpartyId: string | null
  warehouseId: string | null
  vatMode: VatMode
  comment: string | null
}

export interface BinCard {
  bin: string
  name: string
  address: string | null
  director: string | null
  isVatPayer: boolean | null
  kind: 'legal' | 'ip'
  kgdRisk: KgdRisk
  existingId: string | null
}

export type BinLookupAnswer =
  | { found: true; card: BinCard }
  | { found: false; unavailable?: boolean }
  | { found: false; rateLimited: true }

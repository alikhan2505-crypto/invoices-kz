'use client'
// src/lib/crm/client/useCrm.ts
// Контекст кабинета CRM: кто вошёл, активная организация, роли в ней и её план счетов.

import { createContext, useContext } from 'react'
import type { AccountInfoMap } from '../types'
import type { CrmAccount, CrmOrg, CrmRole } from './types'

export interface CrmContextValue {
  userId: string
  org: CrmOrg
  orgs: CrmOrg[]
  roles: CrmRole[]
  accounts: CrmAccount[]
  setActiveOrg: (id: string) => void
  /** Рабочий период 'YYYY-MM' из верхней строки: по нему считают рабочий стол и ОСВ. */
  period: string
  setPeriod: (ym: string) => void
}

export const CrmContext = createContext<CrmContextValue | null>(null)

export function useCrm(): CrmContextValue {
  const v = useContext(CrmContext)
  if (!v) throw new Error('useCrm must be used inside CrmWorkspace')
  return v
}

const any = (roles: readonly CrmRole[], allowed: readonly CrmRole[]) => roles.some((r) => allowed.includes(r))

/** Что показывать в интерфейсе. Настоящая защита в базе и на сервере; здесь только вид экрана. */
export function crmAccess(roles: readonly CrmRole[]) {
  return {
    readLedger: any(roles, ['owner', 'admin', 'accountant']),
    writeLedger: any(roles, ['owner', 'accountant']),
    writeRefs: any(roles, ['owner', 'admin', 'accountant']),
    writeCounterparties: any(roles, ['owner', 'admin', 'accountant', 'sales']),
  }
}

export function accountInfoMap(accounts: readonly CrmAccount[]): AccountInfoMap {
  const out: AccountInfoMap = {}
  for (const a of accounts) {
    out[a.code] = {
      code: a.code,
      subconto: a.subconto,
      isQuantitative: a.isQuantitative,
      isTechnical: a.isTechnical,
    }
  }
  return out
}

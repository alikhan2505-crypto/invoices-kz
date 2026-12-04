'use client'
// Вход в кабинет CRM: сессия, шлюз админа, организация, роли и план счетов. Страницы ниже
// получают готовый контекст и никогда не видят наполовину загруженное состояние.

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import LoadingSpinner from '@/components/LoadingSpinner'
import { supabase } from '@/lib/supabase'
import { setPostLoginRedirect } from '@/lib/postLoginRedirect'
import { bootstrap, listAccounts, listOrgs, myRoles } from '@/lib/crm/client/data'
import { CrmContext, type CrmContextValue } from '@/lib/crm/client/useCrm'
import type { Lang } from '@/lib/crm/types'
import { CRM_TEXT } from '@/lib/i18n/crm'
import { EmptyState, Mono } from './ui'

const ACTIVE_ORG_KEY = 'crm_active_org'

function readActiveOrg(): string | null {
  try {
    return localStorage.getItem(ACTIVE_ORG_KEY)
  } catch {
    return null // приватный режим: откроется своя организация
  }
}

function writeActiveOrg(id: string) {
  try {
    localStorage.setItem(ACTIVE_ORG_KEY, id)
  } catch {
    // выбор запомнится только до перезагрузки
  }
}

type Entrance =
  | { status: 'redirect'; to: '/login' | '/products' }
  | { status: 'error' }
  | { status: 'noOrg' }
  | { status: 'ready'; data: Omit<CrmContextValue, 'setActiveOrg'> }

/** Весь вход целиком: повтор и смена организации заново проверяют и сессию, и доступ. */
async function enter(preferredOrg: string | null): Promise<Entrance> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { status: 'redirect', to: '/login' }

  // Шлюз на время проверки основателем. Ошибка чтения профиля не повод уводить со страницы.
  const { data: profile, error } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
  if (error) throw new Error(error.message)
  if (profile?.is_admin !== true) return { status: 'redirect', to: '/products' }

  const ownId = await bootstrap()
  const orgs = await listOrgs()
  const org = orgs.find((o) => o.id === preferredOrg) ?? orgs.find((o) => o.id === ownId) ?? orgs[0]
  if (!org) return { status: 'noOrg' }
  const [roles, accounts] = await Promise.all([myRoles(org.id, user.id), listAccounts(org.id)])
  return { status: 'ready', data: { userId: user.id, orgs, org, roles, accounts } }
}

export default function CrmWorkspace({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const { lang } = useLanguage()
  // Новый объект = новая попытка входа. Результат действителен только для своей попытки, поэтому
  // ответ старой (сменили организацию, нажали «Повторить») не перекроет новую.
  const [attempt, setAttempt] = useState<{ orgId: string | null }>({ orgId: null })
  const [settled, setSettled] = useState<{ attempt: object; result: Entrance } | null>(null)

  useEffect(() => {
    let alive = true
    enter(attempt.orgId ?? readActiveOrg())
      .catch((e: unknown): Entrance => {
        console.error('crm workspace:', e instanceof Error ? e.message : e)
        return { status: 'error' }
      })
      .then((result) => {
        if (!alive) return
        if (result.status === 'redirect') {
          if (result.to === '/login') setPostLoginRedirect('/crm/desk')
          router.replace(result.to)
          return
        }
        setSettled({ attempt, result })
      })
    return () => {
      alive = false
    }
  }, [attempt, router])

  const result = settled !== null && settled.attempt === attempt ? settled.result : null
  const data = result?.status === 'ready' ? result.data : null
  // Вышли или вошли под другим аккаунтом (в том числе в соседней вкладке): организация и роли на
  // экране уже чужие, поэтому вход проходим заново.
  const userId = data?.userId
  useEffect(() => {
    if (!userId) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== userId) setAttempt({ orgId: null })
    })
    return () => subscription.unsubscribe()
  }, [userId])

  const value = useMemo<CrmContextValue | null>(
    () =>
      data && {
        ...data,
        setActiveOrg: (id) => {
          if (id === data.org.id || !data.orgs.some((o) => o.id === id)) return
          writeActiveOrg(id)
          setAttempt({ orgId: id })
        },
      },
    [data],
  )

  if (result?.status === 'error') {
    return <LoadErrorCard onRetry={() => setAttempt({ orgId: attempt.orgId })} />
  }
  if (result?.status === 'noOrg') {
    const t = CRM_TEXT[lang].workspace
    return (
      <main className="crm-main crm-panel-body">
        <EmptyState title={t.noOrgTitle} text={t.noOrgText} />
      </main>
    )
  }
  if (!value) return <LoadingSpinner />

  return (
    <CrmContext.Provider value={value}>
      <OrgBar value={value} lang={lang} />
      {/* key: при смене организации страница начинает с чистого состояния */}
      <div key={value.org.id}>{children}</div>
    </CrmContext.Provider>
  )
}

function OrgBar({ value, lang }: { value: CrmContextValue; lang: Lang }) {
  const t = CRM_TEXT[lang].workspace
  return (
    <div className="crm-orgbar">
      {value.orgs.length > 1 ? (
        <select
          aria-label={t.org}
          value={value.org.id}
          onChange={(e) => value.setActiveOrg(e.target.value)}
          className="crm-input"
        >
          {value.orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      ) : (
        <span className="crm-text crm-strong">{value.org.name}</span>
      )}
      {value.org.bin && (
        <span className="crm-muted">{t.bin} <Mono>{value.org.bin}</Mono></span>
      )}
    </div>
  )
}

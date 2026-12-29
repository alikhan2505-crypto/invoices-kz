'use client'
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { supabase } from '@/lib/supabase'
import SiteNav from '@/components/SiteNav'
import DesktopShell from '@/components/DesktopShell'
import PageHeader from '@/components/PageHeader'
import PageContainer from '@/components/PageContainer'
import BrandLoader from '@/components/BrandLoader'
import LoadErrorCard from '@/components/LoadErrorCard'
import AiAgentProUpsell from '@/components/aiAgent/AiAgentProUpsell'
import ChannelCards, { WarnIcon, ensureFacebookSdk, type AgentConnection } from '@/components/aiAgent/ChannelCards'
import TestChatPanel from '@/components/aiAgent/TestChatPanel'
import WhatsAppUsage, { NAV_WARNING } from '@/components/aiAgent/WhatsAppUsage'
import { useLanguage } from '@/components/LanguageProvider'
import { aiAgentDict } from '@/lib/i18n/aiAgent'
import { aiAgentFormsDict } from '@/lib/i18n/aiAgentForms'
import { aiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import { hasAiAgentPlan, AI_AGENT_PROFILE_COLUMNS } from '@/lib/aiAgent/planGate'
import { summarizeConnections, type AgentChannel } from '@/lib/aiAgent/connectedChannels'
import { isTemplateKey, type TemplateKey } from '@/lib/aiAgent/agentTemplates'
import { parseDescription } from '@/lib/aiAgent/businessProfile'
import { useCrossHref } from '@/lib/useCrossHref'
import { usePageDocumentTitle } from '@/lib/usePageDocumentTitle'
import { clearUnsavedAboutOf, dropForeignUnsaved, readUnsavedAbout, restoreUnsaved, unsavedChanges, writeUnsavedAbout } from '@/lib/aiAgent/unsavedAbout'
import {
  canLaunch, canGoNext, resumeStep, parseStepParam, hasWorkingChannel, maxReachableStep, clampStep,
  DEFAULT_LAUNCH_MODE, SETUP_STEPS, type LaunchMode, type SetupState, type SetupStep,
} from '@/lib/aiAgent/setupWizard'
import BusinessStep from './BusinessStep'
import AboutStep, { type KaspiShop } from './AboutStep'
import ResumeDraft from './ResumeDraft'
import { describeForm, fillForm, formFromAgent, typedOnly, EMPTY_ABOUT, EMPTY_FORM, type AboutForm, type AboutState, type SalonInfo } from './aboutForm'
import { offersPlanner, openingStep, salonDraft, shouldLinkSalon, shownTemplate, type DraftOffer } from './salonIntent'
import WalletBlock from './WalletBlock'
import { CheckIcon, LINK_CLS, PRIMARY_BTN, PRIMARY_STYLE, SECONDARY_BTN } from './wizardUi'

// Мастер /ai-agent/setup. Шаги (28.12.2026, порядок основателя): 1 «Бизнес»
// (шаблон) → 2 «О вас» → 3 «Проверка» → 4 «Каналы» → 5 «Запуск». Черновик
// создаётся нажатием на карточку шаблона, выключенным: клиентам он не отвечает,
// пока владелец не нажмёт «Запустить» (все обработчики входящих проверяют
// is_enabled). Кому открыт мастер, решает сервер (флаг `wizard` в ответах API,
// canUseSetupWizard); остальные Про идут прежним путём через
// /ai-agent/settings. Тонкая настройка живёт во вкладках настроек.
//
// Состояние шага -- в ?agent=…&step=… через history API (router.replace для
// смены одного query в этом приложении ненадёжен), чтобы обновление страницы и
// возврат из Instagram OAuth (?step=4) открывали нужный шаг. Каждый переход --
// pushState (B11): «Назад» браузера возвращает на прошлый шаг, а не закрывает
// мастер. ?step= всегда прижимается к допустимому (B10): шаги 3–5 -- только
// когда агенту есть что рассказать о бизнесе. ?template=salon (кнопка
// «Подключить агента» на /salon, возврат после создания планировщика) выбирает
// карточку «Салон» за владельца, а привязывается салон только по его нажатию
// (salonIntent.ts).

const EASE = [0.16, 1, 0.3, 1] as const

// = AI_AGENT_CREDIT_PRICE_TENGE × AI_AGENT_CREDITS_PER_AI_REPLY
// (src/lib/aiAgent/wallet.ts тянет service-role клиент и в клиентский бандл
// не годится) -- тот же приём, что в settings/page.tsx и TestChatPanel.tsx.
const REPLY_PRICE_TENGE = 5

// После «Пополнить» баланс приходит не сразу: оплату подтверждает Kaspi, и
// кошелёк в боковой панели о зачислении никому не сообщает. Поэтому шаги
// «Проверка» и «Запуск» сами перечитывают баланс, пока он не вырастет (B9).
const TOPUP_POLL_MS = 8000
const TOPUP_WATCH_MS = 10 * 60 * 1000

// «О вас» сохранили кнопкой «Дальше»: пустое поле владелец оставил пустым сам, и
// при следующем заходе его не заполняем. По базе этого не видно, когда описание
// вышло пустым (салон и магазин это разрешают), поэтому помним в браузере.
const aboutSavedKey = (agentId: string) => `aiAgentSetup.aboutSaved.${agentId}`
function wasAboutSaved(agent: LoadedAgent): boolean {
  if (agent.businessDescription.trim()) return true
  try { return localStorage.getItem(aboutSavedKey(agent.id)) === '1' } catch { return false }
}
function rememberAboutSaved(agentId: string) {
  try { localStorage.setItem(aboutSavedKey(agentId), '1') } catch { /* приватный режим: просто не запомним */ }
}

// Запрос не дошёл: связи нет, это не ошибка сервера, и сказать надо другое.
class OfflineError extends Error {}
type Failure = 'server' | 'offline'
const failureOf = (e: unknown): Failure => (e instanceof OfflineError ? 'offline' : 'server')
const send = (url: string, init: RequestInit) => fetch(url, init).catch(() => { throw new OfflineError() })

// Ключи «сходи и вернись» (crossProduct.ts) -- переживают смену шага (B13).
const HANDOFF_KEYS = ['from', 'back'] as const

// Поля агента, которые POST /api/ai-agent/settings перезаписывает целиком --
// мастер отправляет их обратно такими, какими получил, меняя только
// название, описание и магазин.
type LoadedAgent = {
  id: string
  name: string
  tone: string
  businessDescription: string
  goal: string
  collectFields: string[]
  timezone: string
  currency: string
  customInstructions: string
  stopPhrases: string[]
  historyPairs: number
  kaspiShopConnectionId: string | null
  // «Не использовать магазин Kaspi», выставленный в настройках: сервер тогда не
  // считает магазин источником знаний (запуск), и мастер не должен считать.
  kaspiCatalogOff: boolean
  template: TemplateKey | null
  salonLinked: boolean
  isEnabled: boolean
  isDraft: boolean
  launchedAt: string | null
}

type Requisites = 'ready' | 'company' | 'bank'
type Prefill = { companyName: string; phone: string; requisites: Requisites }
type Loaded = { agent: LoadedAgent; connections: AgentConnection[]; kaspiShops: KaspiShop[]; salon: SalonInfo | null; salonReadFailed: boolean; prefill: Prefill }

// Салону каталог Kaspi знанием не считаем: агенту нужны услуги.
function shopFor(agent: LoadedAgent, shops: KaspiShop[], template: TemplateKey | null, shopId: string | null): KaspiShop | null {
  if (template === 'salon' || agent.kaspiCatalogOff) return null
  return shops.find(sh => sh.id === shopId) || shops.find(sh => sh.isActive) || null
}

// Что о черновике уже сохранено: по этому считаются допустимые шаги.
function savedState(agent: LoadedAgent, shops: KaspiShop[], salon: SalonInfo | null, salonReadFailed: boolean, template: TemplateKey | null): SetupState {
  return {
    name: agent.name,
    description: agent.businessDescription,
    hasKaspiShop: !!shopFor(agent, shops, template, agent.kaspiShopConnectionId),
    // Связанный салон не прочитался: как и запуск, из-за этого не держим.
    hasSalon: agent.salonLinked && (salonReadFailed || !!salon?.services),
  }
}

export default function SetupWizard() {
  const router = useRouter()
  const { lang } = useLanguage()
  const s = aiAgentSetupDict[lang]
  const t = aiAgentDict[lang]
  const tf = aiAgentFormsDict[lang]
  const reduceMotion = !!useReducedMotion()
  const crossHref = useCrossHref()
  // Здесь, а не только в шапке: пока идёт загрузка, шапки на экране нет.
  usePageDocumentTitle(s.pageTitle)

  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [step, setStep] = useState<SetupStep>(1)
  const [agent, setAgent] = useState<LoadedAgent | null>(null)
  const [template, setTemplate] = useState<TemplateKey | null>(null)
  const [about, setAbout] = useState<AboutState>(EMPTY_ABOUT)
  const form = about.form
  // Форма последнего сохранения: с ней сравнивается набранное (unsavedAbout.ts).
  const [savedForm, setSavedForm] = useState<AboutForm>(EMPTY_FORM)
  const userIdRef = useRef('')
  const [salon, setSalon] = useState<SalonInfo | null>(null)
  const [salonReadFailed, setSalonReadFailed] = useState(false)
  const [requisites, setRequisites] = useState<Requisites>('ready')
  // Непривязанные черновики, найденные по ?template=salon: продолжить или создать нового.
  const [resumeOffer, setResumeOffer] = useState<DraftOffer[] | null>(null)
  const [skipPlanner, setSkipPlanner] = useState(false)
  const [kaspiShops, setKaspiShops] = useState<KaspiShop[]>([])
  const [kaspiShopConnectionId, setKaspiShopConnectionId] = useState('')
  const [connections, setConnections] = useState<AgentConnection[]>([])
  const [justConnected, setJustConnected] = useState(false)
  const [igNotice, setIgNotice] = useState<'connected' | 'error' | null>(null)
  // Карточка шаблона, по которой сейчас создаётся или меняется черновик.
  const [picking, setPicking] = useState<TemplateKey | null>(null)
  const [createError, setCreateError] = useState<Failure | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<Failure | null>(null)
  const [walletBalance, setWalletBalance] = useState<number | null>(null)
  const [mode, setMode] = useState<LaunchMode>(DEFAULT_LAUNCH_MODE)
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState<string | null>(null)
  // Пополнение начато (B9): время клика и баланс в тот момент.
  const [topUpWatch, setTopUpWatch] = useState<{ since: number; balance: number | null } | null>(null)
  const topUpWatchRef = useRef<{ since: number; balance: number | null } | null>(null)
  // Фокус и прокрутка нового шага (B4): ставится в goTo, срабатывает в
  // callback-ref заголовка, когда новый шаг РЕАЛЬНО смонтирован (при
  // AnimatePresence mode="wait" это после анимации ухода старого).
  const focusOnMountRef = useRef(false)
  const headingElRef = useRef<HTMLHeadingElement | null>(null)
  // Со страницы не ушли: ответ, пришедший позже, чужой адрес не правит.
  const aliveRef = useRef(true)
  const creatingRef = useRef(false)
  // Выбран «Салон», но планировщика ещё нет: по полям агента этого не видно,
  // поэтому выбор живёт в адресе (?template=salon).
  const salonHintRef = useRef(false)
  // Страницу уже увели (router.replace) -- загрузчик не снимает лоадер.
  const leavingRef = useRef(false)

  async function authHeader() {
    const { data: { session } } = await supabase.auth.getSession()
    return { 'Authorization': `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' }
  }

  // Адрес = источник правды для обновления страницы: ?agent=…&step=….
  // 'push' -- переход между шагами (для «Назад» браузера), 'replace' --
  // первая загрузка и только что созданный черновик.
  function pinUrl(agentId: string | null, nextStep: SetupStep, how: 'push' | 'replace' = 'replace') {
    const current = new URLSearchParams(window.location.search)
    const params = new URLSearchParams()
    if (agentId) params.set('agent', agentId)
    if (agentId) params.set('step', String(nextStep))
    if (agentId && salonHintRef.current) params.set('template', 'salon')
    for (const k of HANDOFF_KEYS) { const v = current.get(k); if (v) params.set(k, v) }
    const qs = params.toString()
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    if (how === 'push') {
      if (url !== `${window.location.pathname}${window.location.search}`) window.history.pushState({ setupStep: nextStep }, '', url)
    } else {
      window.history.replaceState({ setupStep: nextStep }, '', url)
    }
  }

  const goTo = useCallback((nextStep: SetupStep, agentId?: string | null, how: 'push' | 'replace' = 'push') => {
    setStep(nextStep)
    pinUrl(agentId ?? agent?.id ?? null, nextStep, how)
    setSaveError(null)
    setCreateError(null)
    setLaunchError(null)
    setIgNotice(null)
    focusOnMountRef.current = true
  }, [agent?.id])

  // Заголовок нового шага: фокус (клавиатура и скринридер) и наверх. На
  // компьютере прокручивается не окно, а .desktop-shell-scroll (DesktopShell).
  const revealHeading = useCallback((el: HTMLHeadingElement) => {
    focusOnMountRef.current = false
    const behavior: ScrollBehavior = reduceMotion ? 'auto' : 'smooth'
    const container = el.closest('.desktop-shell-scroll') as HTMLElement | null
    if (container && container.scrollHeight > container.clientHeight) container.scrollTo({ top: 0, behavior })
    window.scrollTo({ top: 0, behavior })
    el.focus({ preventScroll: true })
  }, [reduceMotion])
  const headingRef = useCallback((el: HTMLHeadingElement | null) => {
    if (!el) return
    headingElRef.current = el
    if (focusOnMountRef.current) revealHeading(el)
  }, [revealHeading])

  const loadWallet = useCallback(async () => {
    try {
      const res = await fetch('/api/ai-agent/wallet', { headers: await authHeader() })
      if (res.ok) {
        const data = await res.json()
        if (typeof data.balance === 'number') {
          setWalletBalance(data.balance)
          // Баланс вырос после «Пополнить» -- опрос больше не нужен (B9).
          const watch = topUpWatchRef.current
          if (watch && (watch.balance === null || data.balance > watch.balance)) {
            topUpWatchRef.current = null
            setTopUpWatch(null)
          }
        }
      }
    } catch { /* баланс просто не показывается */ }
  }, [])

  // Уйти со страницы: загрузчик после этого лоадер не снимает.
  const leave = useCallback((href: string) => { leavingRef.current = true; router.replace(href) }, [router])

  // Загружает черновик. null: страницу уже увели (чужой, удалённый или
  // запущенный агент, мастер закрыт) либо показана ошибка загрузки.
  const loadAgent = useCallback(async (agentId: string): Promise<Loaded | null> => {
    let data: any
    try {
      const res = await fetch(`/api/ai-agent/settings?agentId=${encodeURIComponent(agentId)}`, { headers: await authHeader() })
      if (res.status === 404) { leave('/ai-agent'); return null }
      if (!res.ok) { setLoadError(true); return null }
      data = await res.json()
    } catch {
      // Сеть/разбор ответа: без try мастер навсегда оставался на лоадере (B1).
      setLoadError(true)
      return null
    }
    const settingsHref = `/ai-agent/settings?agent=${encodeURIComponent(agentId)}`
    // Мастер открыт не всем: решает сервер, остальные идут прежним путём.
    if (data?.wizard !== true) { leave(settingsHref); return null }
    const a = data.agent
    if (!a) { setLoadError(true); return null }
    const loaded: LoadedAgent = {
      id: a.id,
      name: a.name || '',
      tone: a.tone,
      businessDescription: a.businessDescription || '',
      goal: a.goal,
      collectFields: Array.isArray(a.collectFields) ? a.collectFields : [],
      timezone: a.timezone || 'Asia/Almaty',
      currency: a.currency || 'KZT',
      customInstructions: a.customInstructions || '',
      stopPhrases: Array.isArray(a.stopPhrases) ? a.stopPhrases : [],
      historyPairs: typeof a.historyPairs === 'number' ? a.historyPairs : 5,
      kaspiShopConnectionId: a.kaspiShopConnectionId || null,
      kaspiCatalogOff: a.kaspiCatalogOff === true,
      template: isTemplateKey(a.template) ? a.template : null,
      salonLinked: a.salonLinked === true,
      isEnabled: a.isEnabled !== false,
      isDraft: !!a.isDraft,
      launchedAt: a.launchedAt || null,
    }
    // Уже запущенный агент мастеру не нужен -- его место в настройках. До
    // миграции launched_at нет: тогда «запущен» = включён (черновик мастера
    // создаётся выключенным).
    if (loaded.launchedAt || (!loaded.isDraft && loaded.isEnabled)) { clearUnsavedAboutOf(loaded.id); leave(settingsHref); return null }
    return {
      agent: loaded,
      connections: data.connections || [],
      kaspiShops: data.kaspiShops || [],
      salon: data.salon || null,
      salonReadFailed: data.salonReadFailed === true,
      prefill: data.prefill || { companyName: '', phone: '', requisites: 'ready' },
    }
  }, [leave])

  // Черновик по шаблону: создать (без agentId) или сменить шаблон у своего.
  // Какой салон привязать, решает сервер. null: агента уже запустили.
  async function postTemplate(key: TemplateKey, agentId?: string): Promise<string | null> {
    const res = await send('/api/ai-agent/settings', {
      method: 'POST',
      headers: await authHeader(),
      body: JSON.stringify({ draft: true, template: key, ...(agentId ? { agentId, from: template } : {}) }),
    })
    if (res.status === 409 && agentId) { leave(`/ai-agent/settings?agent=${encodeURIComponent(agentId)}`); return null }
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.agent?.id) throw new Error('template failed')
    return data.agent.id
  }

  // keepForm: шаблон сменили посреди работы, набранное в форме остаётся. Иначе
  // черновик открыт заново: возвращаем набранное без «Дальше» (true: оно есть).
  function applyLoaded(l: Loaded, key: TemplateKey | null, keepForm: boolean, justLinked: boolean): boolean {
    salonHintRef.current = key === 'salon' && !l.agent.salonLinked
    setAgent(l.agent)
    setTemplate(key)
    const saved = wasAboutSaved(l.agent)
    if (keepForm) setAbout(prev => fillForm(prev, l, key, { saved, justLinked }))
    setSalon(l.salon)
    setSalonReadFailed(l.salonReadFailed)
    setRequisites(l.prefill.requisites)
    setConnections(l.connections)
    setKaspiShops(l.kaspiShops)
    const server = formFromAgent(l.agent)
    if (keepForm) {
      // Привязка салона убирает из описания часы: то, что сервер поменял сам,
      // сохранённым в форме больше не считаем.
      const before = agent ? formFromAgent(agent) : EMPTY_FORM
      setSavedForm(prev => {
        const saved = { ...prev }
        for (const f of Object.keys(server) as (keyof AboutForm)[]) if (server[f] !== before[f]) saved[f] = server[f]
        return saved
      })
      return false
    }
    const unsaved = readUnsavedAbout(l.agent.id, userIdRef.current)
    const salonFill = unsaved?.salonFill === true && l.agent.salonLinked
    const opened = fillForm({ form: server, filled: {} }, l, key, { saved, justLinked: justLinked || salonFill })
    const restored = restoreUnsaved(opened, unsaved, server)
    const serverShop = l.agent.kaspiShopConnectionId || ''
    const pickedShop = unsaved?.shop
    const shopId = pickedShop?.was === serverShop && (!pickedShop.now || l.kaspiShops.some(sh => sh.id === pickedShop.now)) ? pickedShop.now : serverShop
    setAbout(restored)
    setSavedForm(server)
    setKaspiShopConnectionId(shopId)
    const typed = restored !== opened && JSON.stringify(restored.form) !== JSON.stringify(opened.form)
    // Описание уже есть или его начали писать: владелец когда-то продолжил без планировщика.
    setSkipPlanner(typed || parseDescription(l.agent.businessDescription).text.trim().length > 0)
    return typed || salonFill || shopId !== serverShop
  }

  // Нажатие на карточку шаблона (и ?template= при загрузке), а на шаге 2
  // «Связать с планировщиком»: это тот же выбор карточки «Салон».
  async function chooseTemplate(key: TemplateKey) {
    // Ref, а не только state: два быстрых клика в одном кадре создавали два
    // черновика (B1).
    if (creatingRef.current || saving) return
    if (agent && key === template && !(key === 'salon' && salon && !agent.salonLinked)) { goTo(2); return }
    creatingRef.current = true
    setPicking(key)
    setCreateError(null)
    setSaveError(null)
    try {
      const id = await postTemplate(key, agent?.id)
      if (!id || !aliveRef.current) return
      // Черновик и выбор уже записаны -- сразу в адрес: обновление страницы
      // продолжит его с этим шаблоном, даже если загрузка ниже не удастся, а
      // «Назад» с шага 2 вернёт к карточкам этого же агента, а не создаст второго.
      salonHintRef.current = key === 'salon'
      pinUrl(id, step, 'replace')
      const loaded = await loadAgent(id)
      if (!loaded || !aliveRef.current) return
      applyLoaded(loaded, key, !!agent, loaded.agent.salonLinked && !agent?.salonLinked)
      goTo(2, id, step === 2 ? 'replace' : 'push')
      // Шаг тот же, заголовок уже на экране: кнопка исчезла, фокус на него.
      if (step === 2 && headingElRef.current) revealHeading(headingElRef.current)
    } catch (e) {
      setCreateError(failureOf(e))
    } finally {
      creatingRef.current = false
      setPicking(null)
    }
  }

  // Открыть черновик на нужном шаге. explicit: в адресе ?template=salon, выбрана
  // карточка «Салон». resumed: владелец пришёл с /salon и нажал «Продолжить» у
  // этого черновика, тогда салон привязываем сами. Не вышло -- без привязки.
  async function openDraft(id: string, explicit: boolean, requested: SetupStep | null, isAlive: () => boolean, resumed = false) {
    let chosenNow = false
    let loaded = await loadAgent(id)
    if (!isAlive() || !loaded) return
    if (shouldLinkSalon(loaded.agent, resumed)) {
      const linkedId = await postTemplate('salon', loaded.agent.id).catch(() => undefined)
      if (linkedId === null) return
      if (linkedId) { loaded = await loadAgent(linkedId); chosenNow = true }
      if (!isAlive() || !loaded) return
    }
    // Черновик, созданный ещё старой формой (до мастера), включён
    // (is_enabled = true), просто пока без канала -- так у четырёх агентов
    // на 16.10. Подключи ему канал в мастере, и он ответил бы клиенту до
    // «Запустить». Без канала выключение ни на кого не влияет, поэтому
    // мастер приводит такой черновик к правилу «молчит до запуска».
    if (loaded.agent.isEnabled && !hasWorkingChannel(loaded.connections)) {
      try {
        const res = await fetch(`/api/ai-agent/agents/${encodeURIComponent(loaded.agent.id)}`, {
          method: 'PATCH', headers: await authHeader(), body: JSON.stringify({ isEnabled: false }),
        })
        if (res.ok) loaded.agent.isEnabled = false
      } catch { /* best-effort: запуск всё равно включит агента явно */ }
    }
    const key = shownTemplate(loaded.agent, explicit)
    const unsaved = applyLoaded(loaded, key, false, chosenNow && loaded.agent.salonLinked)
    const saved = savedState(loaded.agent, loaded.kaspiShops, loaded.salon, loaded.salonReadFailed, key)
    const wanted = openingStep(requested, { chosenNow, offer: offersPlanner(loaded.agent, key, !!loaded.salon), unsaved })
    const initial = clampStep(wanted, maxReachableStep(saved), resumeStep({ ...saved, connections: loaded.connections }))
    setStep(initial)
    pinUrl(loaded.agent.id, initial)
  }

  function resumeDraft(id: string) {
    setResumeOffer(null)
    setLoading(true)
    focusOnMountRef.current = true
    openDraft(id, true, null, () => aliveRef.current, true)
      .catch(() => setLoadError(true))
      .finally(() => { if (!leavingRef.current) setLoading(false) })
  }

  useEffect(() => {
    let alive = true
    aliveRef.current = true
    // Адрес читается сразу, до await: HandoffBanner в layout убирает from/back
    // из адреса при монтировании.
    const params = new URLSearchParams(window.location.search)
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { leavingRef.current = true; router.push('/login'); return }
      userIdRef.current = user.id
      dropForeignUnsaved(user.id)
      const draftId = params.get('agent')
      const wanted = params.get('template')
      const { data: profile } = await supabase.from('profiles').select(AI_AGENT_PROFILE_COLUMNS).eq('id', user.id).single()
      if (!alive) return
      if (!hasAiAgentPlan(profile)) { setForbidden(true); return }
      // SDK Meta для WhatsApp: заранее, а не когда смонтируются карточки (B3),
      // иначе первый быстрый клик по WhatsApp упирался в «SDK ещё грузится». Но
      // только тем, кому раздел открыт.
      ensureFacebookSdk()

      // Возврат из Instagram OAuth: показать итог один раз и убрать флаг из адреса.
      if (params.has('instagram_connected')) setIgNotice('connected')
      else if (params.has('instagram_error')) setIgNotice('error')

      loadWallet()
      if (!draftId) {
        const res = await fetch('/api/ai-agent/agents', { headers: await authHeader() })
        if (!res.ok) throw new Error('agents failed')
        const data = await res.json()
        if (!alive) return
        if (data?.wizard !== true) {
          const target = new URLSearchParams({ new: '1' })
          for (const k of HANDOFF_KEYS) { const v = params.get(k); if (v) target.set(k, v) }
          leave(`/ai-agent/settings?${target.toString()}`)
          return
        }
        if (!isTemplateKey(wanted)) return
        if (wanted !== 'salon') {
          // Незаконченный черновик этого же шаблона продолжаем, а не плодим.
          const draft = (Array.isArray(data.agents) ? data.agents : []).find((a: { isDraft?: boolean; template?: string }) => a.isDraft && a.template === wanted)
          if (draft) await openDraft(draft.id, false, null, () => alive)
          else await chooseTemplate(wanted)
          return
        }
        const { resume, offer } = salonDraft(data.agents)
        if (resume) await openDraft(resume, true, null, () => alive)
        else if (offer.length > 0) setResumeOffer(offer)
        else await chooseTemplate('salon')
        return
      }
      await openDraft(draftId, wanted === 'salon', parseStepParam(params.get('step')), () => alive)
    }
    load()
      .catch(() => { if (alive) setLoadError(true) })
      // Лоадер снимается всегда, кроме ухода со страницы (B1): раньше любой
      // сбой загрузки оставлял мастер на лоадере навсегда.
      .finally(() => { if (alive && !leavingRef.current) setLoading(false) })
    return () => { alive = false; aliveRef.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const showsWallet = step === 3 || step === 5

  // Баланс мог измениться в кошельке (пополнение в боковой панели) -- шаги
  // «Проверка» и «Запуск» перечитывают его, когда окно снова в фокусе.
  useEffect(() => {
    if (!showsWallet) return
    loadWallet()
    const onFocus = () => loadWallet()
    const onVisible = () => { if (document.visibilityState === 'visible') loadWallet() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [showsWallet, loadWallet])

  // После «Пополнить» (B9): опрашиваем баланс, пока он не вырос или не
  // прошло 10 минут; на скрытой вкладке не опрашиваем.
  useEffect(() => {
    if (!showsWallet || !topUpWatch) return
    const timer = window.setInterval(() => {
      if (Date.now() - topUpWatch.since > TOPUP_WATCH_MS) { topUpWatchRef.current = null; setTopUpWatch(null); return }
      if (document.visibilityState === 'visible') loadWallet()
    }, TOPUP_POLL_MS)
    return () => window.clearInterval(timer)
  }, [showsWallet, topUpWatch, loadWallet])

  function openTopUp() {
    const watch = { since: Date.now(), balance: walletBalance }
    topUpWatchRef.current = watch
    setTopUpWatch(watch)
    window.dispatchEvent(new Event('open-wallet-panel'))
  }

  const shop = agent ? shopFor(agent, kaspiShops, template, kaspiShopConnectionId || null) : null
  const linkedSalon = template === 'salon' && agent?.salonLinked
    ? { services: salon?.services ?? 0, masters: salon?.masters ?? 0, hours: salon?.hours ?? '', readFailed: salonReadFailed }
    : null
  const description = describeForm(form, linkedSalon?.hours)
  const aboutReady = canGoNext(2, { name: form.name, description, hasKaspiShop: !!shop, hasSalon: !!linkedSalon && (linkedSalon.readFailed || linkedSalon.services > 0) })

  // Набранное без «Дальше» держим в памяти вкладки: уход по меню и перезагрузка
  // его не теряют. Сохранили -- разницы нет, и запись стирается сама.
  const plannerHours = !!linkedSalon?.hours
  useEffect(() => {
    if (!agent || !userIdRef.current) return
    writeUnsavedAbout(agent.id, userIdRef.current, unsavedChanges(about, {
      server: formFromAgent(agent), saved: savedForm, planner: template === 'salon' && !!salon, salonLinked: !!agent.salonLinked, plannerHours,
      shopId: kaspiShopConnectionId, serverShopId: agent.kaspiShopConnectionId || '',
    }))
  }, [agent, about, savedForm, template, salon, plannerHours, kaspiShopConnectionId])

  // «Назад»/«Вперёд» браузера (B11): шаг берётся из адреса и прижимается к
  // допустимому по СОХРАНЁННЫМ названию и описанию (B10).
  useEffect(() => {
    if (!agent) return
    const current = agent
    const max = maxReachableStep(savedState(current, kaspiShops, salon, salonReadFailed, template))
    function onPop() {
      const params = new URLSearchParams(window.location.search)
      if (params.get('agent') !== current.id) { window.location.reload(); return }
      const next = clampStep(parseStepParam(params.get('step')), max, 1)
      setStep(next)
      setSaveError(null)
      setLaunchError(null)
      focusOnMountRef.current = true
      // Шаг мог прижаться, а карточку могли сменить: адрес из истории правим под текущее.
      pinUrl(current.id, next, 'replace')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [agent, kaspiShops, salon, salonReadFailed, template])

  // f: вся форма («Дальше») или только набранное руками (уход со страницы).
  async function saveAbout(f: AboutForm): Promise<boolean> {
    if (!agent) return false
    // Пустое название сервер не принимает: при уходе со страницы остаётся прежнее.
    const name = f.name.trim() || agent.name
    const description = describeForm(f, linkedSalon?.hours)
    setSaving(true)
    setSaveError(null)
    setCreateError(null)
    let failure: Failure | null = 'server'
    try {
      const res = await send('/api/ai-agent/settings', {
        method: 'POST',
        headers: await authHeader(),
        // is_enabled здесь не отправляется: POST с agentId его не трогает,
        // агент остаётся выключенным до «Запустить».
        body: JSON.stringify({
          agentId: agent.id,
          name,
          tone: agent.tone,
          businessDescription: description,
          goal: agent.goal,
          collectFields: agent.collectFields,
          timezone: agent.timezone,
          currency: agent.currency,
          customInstructions: agent.customInstructions,
          historyPairs: agent.historyPairs,
          stopPhrases: agent.stopPhrases,
          kaspiShopConnectionId: kaspiShopConnectionId || null,
        }),
      })
      if (res.ok) {
        failure = null
        setAgent(prev => prev ? { ...prev, name, businessDescription: description, kaspiShopConnectionId: kaspiShopConnectionId || null } : prev)
        setSavedForm(f)
        // Сохранили всю форму: подстановки теперь подтверждены.
        if (f === form) setAbout(prev => ({ ...prev, filled: {} }))
      }
    } catch (e) {
      failure = failureOf(e)
    }
    setSaving(false)
    setSaveError(failure)
    return failure === null
  }

  async function next() {
    if (step === 2) {
      if (!agent || !aboutReady || saving || creatingRef.current || !(await saveAbout(form))) return
      rememberAboutSaved(agent.id)
    }
    if (step === 4 && !hasWorkingChannel(connections)) return
    if (step < 5) goTo((step + 1) as SetupStep)
  }

  async function launch() {
    if (!agent || launching || !canLaunch(connections)) return
    setLaunching(true)
    setLaunchError(null)
    try {
      const res = await fetch(`/api/ai-agent/agents/${encodeURIComponent(agent.id)}/launch`, {
        method: 'POST',
        headers: await authHeader(),
        body: JSON.stringify({ mode }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setLaunchError(data?.error === 'no_channel' ? s.launchNeedsChannel : data?.error === 'needs_business' ? s.launchNeedsBusiness : s.launchError)
        setLaunching(false)
        return
      }
      clearUnsavedAboutOf(agent.id)
      router.push('/ai-agent/overview')
    } catch {
      setLaunchError(s.launchError)
      setLaunching(false)
    }
  }

  if (loading) return (
    <DesktopShell>
      <main className="page-surface-in-shell min-h-screen pb-6 lg:min-h-full">
        <SiteNav />
        <BrandLoader />
      </main>
    </DesktopShell>
  )

  if (loadError) return (
    <DesktopShell>
      <main className="page-surface-in-shell min-h-screen pb-6 lg:min-h-full">
        <SiteNav />
        <PageContainer variant="full" className="pb-6">
          <PageHeader title={s.pageTitle} backHref="/ai-agent" />
          <LoadErrorCard onRetry={() => window.location.reload()} />
        </PageContainer>
      </main>
    </DesktopShell>
  )

  if (forbidden) return (
    <DesktopShell>
      <main className="page-surface-in-shell min-h-screen pb-6 lg:min-h-full">
        <SiteNav />
        <AiAgentProUpsell title={s.pageTitle} />
      </main>
    </DesktopShell>
  )

  const channelSummary = summarizeConnections(connections)
  const whatsappConnected = connections.some(c => c.channel === 'whatsapp' && c.status === 'active')
  const channelLabel = (ch: AgentChannel) =>
    ch === 'website' ? t.channelWebsite : ch === 'api' ? t.channelApi : ch === 'whatsapp' ? 'WhatsApp' : ch === 'instagram' ? 'Instagram' : 'Telegram'

  const failText = (f: Failure | null, text: string) => (f === 'offline' ? s.offlineError : f ? text : null)

  // Планировщика ещё нет: выбор «Салон» едет с собой в адресах возврата.
  const salonHint = template === 'salon' && !agent?.salonLinked ? '&template=salon' : ''
  const fineTuneHref = agent ? `/ai-agent/settings?agent=${encodeURIComponent(agent.id)}${salonHint}` : '/ai-agent'
  const askPlanner = template === 'salon' && !linkedSalon && !salon && !skipPlanner
  const plannerOffer = !!agent && offersPlanner(agent, template, !!salon)
  // Ссылки со страницы на шаге 2 сначала сохраняют форму (B8): иначе набранное
  // терялось. Не сохранилось -- остаёмся и показываем ошибку.
  async function leaveTo(e: ReactMouseEvent<HTMLAnchorElement>, href: string) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    if (step !== 2 || !agent) return
    // Идёт привязка салона или сохранение: уход подождёт, иначе запись затрёт запись.
    if (saving || creatingRef.current) { e.preventDefault(); return }
    // Уходят создавать планировщик или форма скрыта: сохраняем только набранное
    // руками. Подставленное из профиля потом заменят данные салона.
    const f = askPlanner || href === salonNewHref ? typedOnly(about) : form
    const dirty = (f.name.trim() || agent.name) !== agent.name || describeForm(f, linkedSalon?.hours) !== agent.businessDescription
      || (kaspiShopConnectionId || null) !== agent.kaspiShopConnectionId
    if (!dirty) return
    e.preventDefault()
    if (!(await saveAbout(f))) return
    if (href.startsWith('http')) window.location.assign(href)
    else router.push(href)
  }
  const backToAbout = agent ? `/ai-agent/setup?agent=${encodeURIComponent(agent.id)}&step=2${salonHint}` : '/ai-agent/setup'
  const salonNewHref = crossHref('salon', '/salon/new', 'aiAgent', backToAbout)

  const fineTune = agent && (
    <div className="text-sm mt-6 pt-4 text-center" style={{ color: 'var(--nav-text-muted)', borderTop: '1px solid var(--nav-border-soft)' }}>
      <Link href={fineTuneHref} onClick={e => leaveTo(e, fineTuneHref)} aria-disabled={saving || (step === 2 && picking !== null) || undefined} className={LINK_CLS} style={{ color: 'var(--nav-accent)' }}>
        {s.fineTuneLink} →
      </Link>
      <p>{s.fineTuneText}</p>
    </div>
  )
  const stepHead = (title: string, text: string) => (
    <>
      <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold mb-1 outline-none" style={{ color: 'var(--nav-text-primary)' }}>{title}</h2>
      <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{text}</p>
    </>
  )
  const backBtn = (to: SetupStep) => (
    <button type="button" onClick={() => goTo(to)} className={SECONDARY_BTN} style={{ color: 'var(--nav-text-primary)' }}>{s.back}</button>
  )

  return (
    <DesktopShell>
      <main className="page-surface-in-shell min-h-screen pb-6 lg:min-h-full">
        <SiteNav />
        <PageContainer variant="full" className="pb-6">
          {/* Название страницы -- h1 шапки (оно же название вкладки); заголовки шагов ниже -- h2 с фокусом при смене шага. */}
          <PageHeader title={s.pageTitle} backHref="/ai-agent" />

          {/* Мастер -- один поток шагов: на широком экране по центру рамки раздела, а не у левого края. */}
          <div className="max-w-2xl lg:mx-auto xl:max-w-3xl">

          <nav aria-label={s.pageTitle} className="mb-5">
            <div className="flex items-baseline justify-between gap-3 mb-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--nav-text-secondary)' }}>
                {s.stepOf(step, SETUP_STEPS.length)}
                <span className="sm:hidden" aria-hidden style={{ color: 'var(--nav-text-muted)' }}>{' · '}{s.stepLabels[step - 1]}</span>
              </span>
              {agent && <span className="text-xs truncate min-w-0" style={{ color: 'var(--nav-text-muted)' }}>{agent.name}</span>}
            </div>
            <ol className="grid grid-cols-5 gap-1.5">
              {SETUP_STEPS.map(n => {
                const done = n < step
                const current = n === step
                return (
                  <li key={n} aria-current={current ? 'step' : undefined} className="min-w-0">
                    <div className="h-1.5 rounded-full" style={{ background: done || current ? 'var(--nav-accent)' : 'var(--nav-border)', opacity: done ? 0.55 : 1 }} />
                    {/* На телефоне подпись только для скринридера (B7). */}
                    <div className="sr-only sm:not-sr-only sm:block text-[11px] mt-1.5 truncate font-medium" style={{ color: current ? 'var(--nav-text-primary)' : 'var(--nav-text-muted)' }}>
                      {s.stepLabels[n - 1]}
                    </div>
                  </li>
                )
              })}
            </ol>
          </nav>

          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              key={step}
              initial={reduceMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -6, transition: { duration: 0.15, ease: EASE } }}
              transition={{ duration: reduceMotion ? 0 : 0.25, ease: EASE }}
            >
              {step === 1 && resumeOffer && (
                <ResumeDraft s={s} lang={lang} headingRef={headingRef} drafts={resumeOffer} onResume={resumeDraft} onNew={() => { setResumeOffer(null); chooseTemplate('salon') }} />
              )}

              {step === 1 && !resumeOffer && (
                <BusinessStep s={s} headingRef={headingRef} selected={template} busy={picking} error={failText(createError, agent ? s.changeError : s.createError)} onPick={chooseTemplate} onNext={next} />
              )}

              {step === 2 && agent && (
                <>
                  <AboutStep
                    s={s} tf={tf} headingRef={headingRef} template={template}
                    form={form} onChange={patch => setAbout(prev => ({ ...prev, form: { ...prev.form, ...patch } }))}
                    linkedSalon={linkedSalon} askPlanner={askPlanner} onSkipPlanner={() => setSkipPlanner(true)}
                    link={plannerOffer ? { busy: picking !== null, error: failText(createError, s.linkSalonError), onLink: () => chooseTemplate('salon') } : null}
                    shop={shop} shops={kaspiShops} shopId={kaspiShopConnectionId} onShopId={setKaspiShopConnectionId}
                    requisitesReady={requisites === 'ready'}
                    hrefs={{
                      salonNew: salonNewHref,
                      salonSettings: crossHref('salon', '/salon/settings', 'aiAgent', backToAbout),
                      requisites: crossHref('invoices', requisites === 'bank' ? '/profile/banks' : '/profile/requisites', 'aiAgent', backToAbout),
                    }}
                    onLeave={leaveTo} saving={saving} saveError={failText(saveError, s.saveError)} canNext={aboutReady}
                    onBack={() => goTo(1)} onNext={next}
                  />
                  {fineTune}
                </>
              )}

              {step === 3 && agent && (
                <div>
                  {stepHead(s.testTitle, s.testText)}
                  <div className="nav-glass rounded-2xl p-4 mb-3">
                    <WalletBlock s={s} step="test" balance={walletBalance} price={REPLY_PRICE_TENGE} onTopUp={openTopUp} />
                  </div>
                  <TestChatPanel agentId={agent.id} suggestions={template === 'salon' && !linkedSalon ? s.suggestionsNoPlanner : s.suggestions[template ?? 'other']} onReply={loadWallet} />
                  <div className="flex items-center justify-between gap-3 mt-4">
                    {backBtn(2)}
                    <button type="button" onClick={next} className={PRIMARY_BTN} style={PRIMARY_STYLE}>{s.next}</button>
                  </div>
                  {fineTune}
                </div>
              )}

              {step === 4 && agent && (
                <div>
                  {stepHead(s.channelsTitle, s.channelsText)}
                  {igNotice === 'connected' && (
                    <div role="status" className="rounded-xl px-3.5 py-2.5 mb-3 text-sm flex items-center gap-2" style={{ background: 'var(--nav-success-soft)', color: 'var(--nav-text-primary)' }}>
                      <span style={{ color: 'var(--nav-success)' }}><CheckIcon /></span> {s.instagramConnected}
                    </div>
                  )}
                  {igNotice === 'error' && (
                    <div role="alert" className="rounded-xl px-3.5 py-2.5 mb-3 text-sm" style={{ background: 'var(--nav-bg)', color: 'var(--nav-critical)' }}>{tf.errConnectInstagram}</div>
                  )}
                  <ChannelCards
                    agentId={agent.id}
                    connections={connections}
                    setConnections={setConnections}
                    layout="wizard"
                    returnTo={salonHint ? 'setup-salon' : 'setup'}
                    onClearNotice={() => setIgNotice(null)}
                    onConnected={() => setJustConnected(true)}
                    whatsappExtra={<WhatsAppUsage agentId={agent.id} />}
                  />
                  <div role="status" aria-live="polite" className="mt-3 text-sm" style={{ color: 'var(--nav-text-muted)' }}>
                    {!hasWorkingChannel(connections) ? s.channelsLater : justConnected && (
                      <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--nav-success)' }}><CheckIcon /> {s.channelConnectedNote}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
                    {backBtn(3)}
                    <div className="flex items-center gap-2">
                      {!hasWorkingChannel(connections) && (
                        <button type="button" onClick={() => goTo(5)} className={SECONDARY_BTN} style={{ color: 'var(--nav-text-primary)' }}>{s.channelsSkip}</button>
                      )}
                      <button type="button" onClick={next} disabled={!hasWorkingChannel(connections)} className={PRIMARY_BTN} style={PRIMARY_STYLE}>{s.next}</button>
                    </div>
                  </div>
                  {fineTune}
                </div>
              )}

              {step === 5 && agent && (
                <div>
                  {stepHead(s.launchTitle, s.launchText)}

                  <div className="nav-glass nav-card-accent rounded-2xl p-5 space-y-4">
                    {/* Каналы */}
                    <div>
                      <div className="text-xs font-semibold uppercase mb-1.5" style={{ color: 'var(--nav-text-muted)', letterSpacing: '0.06em' }}>{s.channelsLabel}</div>
                      {channelSummary.length > 0 ? (
                        <ul className="space-y-1">
                          {channelSummary.map(ch => (
                            <li key={ch.channel} className="text-sm flex items-center gap-1.5 min-w-0"
                              style={{ color: ch.state === 'ok' ? 'var(--nav-success)' : 'var(--nav-critical)' }}>
                              {ch.state === 'ok' ? <CheckIcon /> : <WarnIcon />}
                              <span className="truncate">
                                {ch.state === 'ok' ? channelLabel(ch.channel) : t.channelReconnect(channelLabel(ch.channel))}
                                {ch.state === 'ok' && ch.account && <span style={{ color: 'var(--nav-text-secondary)' }}>{' · '}{ch.account}</span>}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="text-sm" style={{ color: 'var(--nav-text-muted)' }}>{s.noChannelYet}</div>
                      )}
                      {whatsappConnected && (
                        <div className="mt-3">
                          <WhatsAppUsage agentId={agent.id} />
                        </div>
                      )}
                    </div>

                    {/* Кошелёк */}
                    <div className="pt-4" style={{ borderTop: '1px solid var(--nav-border-soft)' }}>
                      <WalletBlock s={s} step="launch" balance={walletBalance} price={REPLY_PRICE_TENGE} onTopUp={openTopUp} />
                    </div>

                    {/* Режим */}
                    <div aria-hidden="true" style={{ borderTop: '1px solid var(--nav-border-soft)' }} />
                    <fieldset>
                      <legend className="text-xs font-semibold uppercase mb-2" style={{ color: 'var(--nav-text-muted)', letterSpacing: '0.06em' }}>{s.modeTitle}</legend>
                      <div className="space-y-2">
                        {([
                          ['active', s.modeActive, s.modeActiveHint],
                          ['training', s.modeTraining, s.modeTrainingHint],
                        ] as const).map(([value, label, hint]) => {
                          const checked = mode === value
                          return (
                            <label key={value} className="flex items-start gap-3 rounded-xl p-3 cursor-pointer transition-colors"
                              style={{ background: checked ? 'var(--nav-accent-soft)' : 'var(--nav-bg)', outline: checked ? '2px solid var(--nav-accent)' : 'none', outlineOffset: -2 }}>
                              <input type="radio" name="launch-mode" value={value} checked={checked} onChange={() => setMode(value)}
                                // Рисуем сами: родной кружок в тёмной теме залит белым и похож на выбранный.
                                className="mt-0.5 appearance-none rounded-full w-4 h-4 flex-shrink-0"
                                style={{ background: 'var(--nav-surface-elevated)', border: checked ? '5px solid var(--nav-accent)' : '2px solid var(--nav-text-muted)' }} />
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold" style={{ color: 'var(--nav-text-primary)' }}>{label}</span>
                                <span className="block text-sm mt-0.5" style={{ color: 'var(--nav-text-secondary)' }}>{hint}{value === 'active' && linkedSalon ? ` ${s.modeActiveSalonHint}` : ''}</span>
                              </span>
                            </label>
                          )
                        })}
                      </div>
                      {mode === 'training' && (
                        <div className="rounded-xl px-3.5 py-2.5 mt-2 text-sm flex items-start gap-2" style={{ background: 'var(--nav-bg)', color: 'var(--nav-text-primary)', border: '1px solid var(--nav-border)' }}>
                          <span className="mt-0.5" style={{ color: NAV_WARNING }}><WarnIcon /></span>
                          <span>{s.modeTrainingWarn}</span>
                        </div>
                      )}
                    </fieldset>
                  </div>

                  {!canLaunch(connections) && (
                    <div className="rounded-xl px-3.5 py-2.5 mt-3 text-sm flex items-center justify-between gap-3 flex-wrap" style={{ background: 'var(--nav-accent-soft)', color: 'var(--nav-text-primary)' }}>
                      <span>{s.launchNeedsChannel}</span>
                      <button type="button" onClick={() => goTo(4)} className={LINK_CLS} style={{ color: 'var(--nav-accent)' }}>{s.toChannelStep} →</button>
                    </div>
                  )}

                  <div role="status" aria-live="polite" className="mt-3 text-sm empty:hidden">
                    {launchError && <span style={{ color: 'var(--nav-critical)' }}>{launchError}</span>}
                  </div>
                  <div className="flex items-center justify-between gap-3 mt-4">
                    {backBtn(4)}
                    <button type="button" onClick={launch} disabled={launching || !canLaunch(connections)} className={PRIMARY_BTN} style={PRIMARY_STYLE}>
                      {launching ? s.launching : s.launchButton}
                    </button>
                  </div>
                  {fineTune}
                </div>
              )}
            </motion.section>
          </AnimatePresence>
          </div>
        </PageContainer>
      </main>
    </DesktopShell>
  )
}

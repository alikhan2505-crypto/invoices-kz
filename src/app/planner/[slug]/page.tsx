'use client'
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { useParams } from 'next/navigation'
import QRCode from 'qrcode'
import type { AnalyticsSummary } from '@/lib/planner/analytics'
import { serviceKey } from '@/lib/salonCrm/price'
import { localizeDate } from '@/lib/date'
import { supabase } from '@/lib/supabase'
import { PLANNER_LOGIN_RETURN } from '@/lib/postLoginDestination'
import {
  buildDayColumns, defaultBookingTime, mastersForService, plannerPhoneInput, manualBookingPhone, type SalonRoster,
  bookableServices, masterAfterServiceChange,
} from '@/lib/planner/bookingForm'
import {
  DEFAULT_BOOKING_MINUTES, bookingMinutes, findMasterConflict, masterBusyIntervals, masterBusyLine, masterBusyMessage,
  minutesForService, type MasterConflict, type ServiceMinutes,
} from '@/lib/planner/bookingConflict'
import { resolveKzDateTime } from '@/lib/aiAgent/bookingDrafts'
import { agendaSource, EMPTY_AGENDA, mergeAgenda, type Agenda, type Booking, type Draft } from '@/lib/planner/agenda'
import { startAutoRefresh, type AutoRefresh } from '@/lib/planner/autoRefresh'
import { holdScroll } from '@/lib/planner/scrollAnchor'
import { draftNotes } from '@/lib/planner/draftNotes'
import { trackArrivals } from '@/lib/planner/newArrivals'
import { startPlannerSound, type PlannerSound, type SoundState } from '@/lib/planner/plannerSound'
import { PlannerDialog } from './PlannerDialog'
import './planner-form.css'

type LoginState = { code: string; botUsername: string; qrDataUrl: string | null }

type Theme = 'light' | 'dark' | 'auto'
type Lang = 'ru' | 'kk'

// Planner-only UI strings. Deliberately scoped to what the OWNER reads in
// this page's own chrome -- the quick-reply message BODIES sent to
// customers (buildQuickReplies below) are a separate, more consequential
// translation surface handled on their own.
const STRINGS = {
  ru: {
    loading: 'Загрузка…',
    salonNotFound: 'Салон не найден',
    loginFailed: 'Не удалось начать вход',
    loginTitle: 'Вход в планировщик',
    loginBody: 'Откройте Telegram на телефоне, отсканируйте QR-код и нажмите «Да, это я». Так мы убедимся, что вы владелец салона.',
    qrAlt: 'QR для входа в планировщик',
    qrPreparing: 'Готовлю QR…',
    cabinetLogin: 'Войти через кабинет invoices.kz',
    cabinetLoginHint: 'Вы уже вошли в invoices.kz на этом устройстве.',
    cabinetSharedHint: 'На общем экране салона входите по QR. После входа через кабинет здесь останутся открыты и ваши счета.',
    notYourSalon: 'Этот планировщик принадлежит другому аккаунту',
    hintAgent: 'Записей уже {n}. ИИ-агент будет готовить записи клиентов из WhatsApp и Instagram, вам останется их подтвердить.',
    hintMore: 'Подробнее',
    hintHide: 'Скрыть',
    plannerTitle: 'Планировщик',
    addBooking: 'Добавить бронь',
    draftsHeading: 'Черновики записей',
    noName: 'Без имени',
    lastErrorPrefix: 'Ошибка при прошлой попытке:',
    confirm: 'Подтвердить',
    reject: 'Отклонить',
    decideFailed: 'Не удалось выполнить действие',
    back: 'Назад',
    rejectPrompt: 'Отклонить заявку клиента?',
    rejectYes: 'Да, отклонить',
    cancelYes: 'Да, отменить запись',
    noShowYes: 'Да, не пришёл',
    draftGone: 'Эта заявка уже обработана.',
    draftChanged: 'Клиент изменил заявку. Проверьте её ещё раз.',
    masterNotFit: 'Этот мастер не подходит. Выберите другого.',
    reconHeading: 'Вечерняя сверка',
    reconHint: 'Отметьте, кто пришёл. Сумма уйдёт в учёт CRM черновиком реализации, проверьте её.',
    reconCame: 'Пришёл',
    reconNoShow: 'Не пришёл',
    reconAmount: 'Сумма, ₸',
    reconAmountNeeded: 'Укажите сумму визита',
    reconFailed: 'Не удалось сохранить визит',
    reconNoShowConfirm: 'Клиент не пришёл? Запись будет отменена.',
    visitDone: 'Визит подтверждён',
    scheduleHeading: 'Расписание',
    noBookings: 'На этот день записей нет.',
    unassigned: 'Без мастера',
    cancelled: 'отменена',
    message: 'Написать',
    reschedule: 'Перенести',
    cancel: 'Отменить',
    confirmCancelPrompt: 'Отменить эту запись?',
    cancelFailed: 'Не удалось отменить',
    close: 'Закрыть',
    addBookingTitle: 'Добавить бронь',
    serviceLabel: 'Услуга',
    chooseService: 'Выберите услугу',
    masterLabel: 'Мастер',
    chooseMaster: 'Выберите мастера',
    masterRequired: 'Выберите мастера, чтобы добавить запись.',
    noMasterForService: 'Эту услугу пока не делает ни один мастер. Отметьте мастеров в настройках салона.',
    hiddenServices: 'Без мастера скрыты: {list}. Отметьте мастеров в настройках салона.',
    noServicesWithMasters: 'Ни у одной услуги пока нет мастера. Отметьте в настройках салона, кто какие услуги делает.',
    timeBusy: 'Это время занято',
    dateLabel: 'Дата',
    timeLabel: 'Время',
    phoneIncomplete: 'Номер телефона: 10 цифр после +7',
    clientName: 'Имя клиента',
    clientPhone: 'Телефон клиента',
    saving: 'Сохраняю…',
    add: 'Добавить',
    saveFailed: 'Не удалось сохранить',
    messageClientTitle: 'Написать клиенту',
    loadingThread: 'Загружаю переписку…',
    noThread: 'Переписки пока нет.',
    messageText: 'Текст сообщения',
    sending: 'Отправляю…',
    send: 'Отправить',
    sendFailed: 'Не удалось отправить',
    rescheduleTitle: 'Перенести запись',
    rescheduleFailed: 'Не удалось перенести',
    qrReplyConfirm: 'Подтвердить',
    qrReplyRemind: 'Напомнить',
    qrReplyReschedule: 'Предложить перенос',
    qrReplyLate: 'Клиент опаздывает',
    themeLight: 'Светлая тема',
    themeDark: 'Тёмная тема',
    themeAuto: 'Как в системе',
    soundName: 'Звук новых заявок',
    soundOn: 'Звук включён',
    soundOff: 'Звук выключен',
    soundChecking: 'Проверяем звук',
    soundBlocked: 'Коснитесь, чтобы включить звук',
    tabSchedule: 'Расписание',
    tabClients: 'Клиенты',
    regularBadge: 'Постоянный',
    visitsCount: 'визитов',
    lastVisit: 'Последний визит',
    noPhone: 'Без телефона',
    noClients: 'Пока нет клиентов с завершёнными визитами.',
    clientProfileTitle: 'Профиль клиента',
    visitHistory: 'История посещений',
    tabAnalytics: 'Аналитика',
    analyticsTotalBookings: 'Записей за 8 недель',
    analyticsCancellationRate: 'Процент отмен',
    analyticsWeekly: 'По неделям',
    analyticsByMaster: 'По мастерам',
    analyticsNoData: 'Пока нет данных за последние 8 недель.',
    analyticsBookingsSuffix: 'записей',
    analyticsWeekOf: 'Неделя с',
  },
  kk: {
    loading: 'Жүктелуде…',
    salonNotFound: 'Салон табылмады',
    loginFailed: 'Кіруді бастау сәтсіз аяқталды',
    loginTitle: 'Жоспарлағышқа кіру',
    loginBody: 'Телефоныңызда Telegram-ды ашып, QR-кодты сканерлеңіз де, «Да, это я» түймесін басыңыз. Осылай сіздің салон иесі екеніңізді тексереміз.',
    qrAlt: 'Жоспарлағышқа кіру үшін QR-код',
    qrPreparing: 'QR дайындалуда…',
    cabinetLogin: 'invoices.kz кабинеті арқылы кіру',
    cabinetLoginHint: 'Сіз осы құрылғыда invoices.kz-ке кірдіңіз.',
    cabinetSharedHint: 'Салонның ортақ экранында QR арқылы кіріңіз. Кабинет арқылы кірсеңіз, мұнда шоттарыңыз да ашық қалады.',
    notYourSalon: 'Бұл жоспарлағыш басқа аккаунтқа тиесілі',
    hintAgent: 'Жазылулар саны {n}. AI-агент WhatsApp пен Instagram-нан келген клиенттерге жазылу өтінімдерін жасайды, ал сіз оларды растайсыз.',
    hintMore: 'Толығырақ',
    hintHide: 'Жасыру',
    plannerTitle: 'Жоспарлағыш',
    addBooking: 'Жазылу қосу',
    draftsHeading: 'Жазылу жобалары',
    noName: 'Аты көрсетілмеген',
    lastErrorPrefix: 'Алдыңғы әрекеттегі қате:',
    confirm: 'Растау',
    reject: 'Қабылдамау',
    decideFailed: 'Әрекет орындалмады',
    // kk: от back до noShowYes вычитано основателем 31.12.2026.
    back: 'Артқа',
    rejectPrompt: 'Клиенттің өтінімін қабылдамайсыз ба?',
    rejectYes: 'Иә, қабылдамау',
    cancelYes: 'Иә, жазылудан бас тарту',
    noShowYes: 'Иә, келмеді',
    // kk: draftGone, draftChanged, masterNotFit вычитано основателем 31.12.2026.
    draftGone: 'Бұл өтінім әлдеқашан өңделген.',
    draftChanged: 'Клиент өтінімді өзгертті. Оны қайта тексеріңіз.',
    masterNotFit: 'Бұл шебер сәйкес келмейді. Басқа шеберді таңдаңыз.',
    reconHeading: 'Кешкі салыстыру',
    reconHint: 'Кім келгенін белгілеңіз. Сома CRM есебіне сатылым жобасы ретінде түседі, оны тексеріңіз.',
    reconCame: 'Келді',
    reconNoShow: 'Келмеді',
    reconAmount: 'Сомасы, ₸',
    reconAmountNeeded: 'Визит сомасын көрсетіңіз',
    reconFailed: 'Визитті сақтау мүмкін болмады',
    reconNoShowConfirm: 'Клиент келмеді ме? Жазылу бас тартылады.',
    visitDone: 'Визит расталды',
    scheduleHeading: 'Кесте',
    noBookings: 'Бұл күнге жазылу жоқ.',
    unassigned: 'Шебер көрсетілмеген',
    cancelled: 'күші жойылды',
    message: 'Жазу',
    reschedule: 'Ауыстыру',
    cancel: 'Болдырмау',
    confirmCancelPrompt: 'Бұл жазылуды болдырмау керек пе?',
    cancelFailed: 'Болдырмау сәтсіз аяқталды',
    close: 'Жабу',
    addBookingTitle: 'Жазылу қосу',
    serviceLabel: 'Қызмет',
    // kk: 28.12 жаңа жолдар, вычитка основателя әлі жоқ (непроверено).
    chooseService: 'Қызметті таңдаңыз',
    masterLabel: 'Шебер',
    noMasterForService: 'Бұл қызметті әзірге бірде-бір шебер орындамайды. Шеберлерді салон баптауларында белгілеңіз.',
    // kk: от chooseMaster до timeBusy вычитано основателем 28.12.2026.
    chooseMaster: 'Шеберді таңдаңыз',
    masterRequired: 'Жаңа жазылу қосу үшін шеберді таңдаңыз.',
    hiddenServices: 'Шебері жоқ қызметтер жасырылды: {list}. Шеберлерді салонның баптауларында белгілеңіз.',
    noServicesWithMasters: 'Әзірге бірде-бір қызметке шебер тағайындалмаған. Қай шебер қандай қызмет көрсететінін салонның баптауларында белгілеңіз.',
    timeBusy: 'Бұл уақыт бос емес',
    // kk: dateLabel, timeLabel, phoneIncomplete вычитаны основателем 29.12.2026.
    dateLabel: 'Күні',
    timeLabel: 'Уақыты',
    phoneIncomplete: 'Телефон нөмірі: +7-ден кейін 10 цифр',
    clientName: 'Клиенттің аты',
    clientPhone: 'Клиенттің телефоны',
    saving: 'Сақталуда…',
    add: 'Қосу',
    saveFailed: 'Сақтау сәтсіз аяқталды',
    messageClientTitle: 'Клиентке жазу',
    loadingThread: 'Хат-хабар жүктелуде…',
    noThread: 'Әзірге хат-хабар жоқ.',
    messageText: 'Хабарлама мәтіні',
    sending: 'Жіберілуде…',
    send: 'Жіберу',
    sendFailed: 'Жіберу сәтсіз аяқталды',
    rescheduleTitle: 'Жазылуды ауыстыру',
    rescheduleFailed: 'Ауыстыру сәтсіз аяқталды',
    qrReplyConfirm: 'Растау',
    qrReplyRemind: 'Еске салу',
    qrReplyReschedule: 'Ауыстыруды ұсыну',
    qrReplyLate: 'Клиент кешігуде',
    themeLight: 'Ашық тема',
    themeDark: 'Қараңғы тема',
    themeAuto: 'Жүйе бойынша',
    soundName: 'Жаңа өтінімдердің дыбысы',
    soundOn: 'Дыбыс қосулы',
    soundOff: 'Дыбыс өшірулі',
    soundChecking: 'Дыбысты тексеріп жатырмыз',
    soundBlocked: 'Дыбысты қосу үшін түртіңіз',
    tabSchedule: 'Кесте',
    tabClients: 'Клиенттер',
    regularBadge: 'Тұрақты',
    visitsCount: 'келу',
    lastVisit: 'Соңғы келуі',
    noPhone: 'Телефон жоқ',
    noClients: 'Әзірге аяқталған келу жоқ.',
    clientProfileTitle: 'Клиент профилі',
    visitHistory: 'Келу тарихы',
    tabAnalytics: 'Аналитика',
    analyticsTotalBookings: '8 аптадағы жазылулар',
    analyticsCancellationRate: 'Болдырмау пайызы',
    analyticsWeekly: 'Апта бойынша',
    analyticsByMaster: 'Шебер бойынша',
    analyticsNoData: 'Соңғы 8 аптада деректер жоқ.',
    analyticsBookingsSuffix: 'жазылу',
    analyticsWeekOf: 'Апта басы',
  },
} as const

function t(lang: Lang, key: keyof typeof STRINGS['ru']): string {
  return STRINGS[lang][key]
}

// Own localStorage keys, deliberately separate from the main app's
// ThemeProvider ('theme') -- see the .planner-shell comment in
// globals.css for why (shared reception tablet, not a personal account
// setting). Same safe pattern as ThemeProvider.tsx: a static default for
// the first (SSR-matching) render, the real stored value applied in an
// effect after hydration. Default 'dark' (not 'auto') so nobody who
// already uses this page sees an unrequested look change the moment this
// ships -- light/auto are opt-in via the new switch.
function usePlannerPrefs() {
  const [theme, setThemeState] = useState<Theme>('dark')
  const [lang, setLangState] = useState<Lang>('ru')

  useEffect(() => {
    const savedTheme = localStorage.getItem('planner_theme')
    if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'auto') setThemeState(savedTheme)
    const savedLang = localStorage.getItem('planner_lang')
    if (savedLang === 'ru' || savedLang === 'kk') setLangState(savedLang)
  }, [])

  function setTheme(v: Theme) {
    setThemeState(v)
    localStorage.setItem('planner_theme', v)
  }
  function setLang(v: Lang) {
    setLangState(v)
    localStorage.setItem('planner_lang', v)
  }

  return { theme, setTheme, lang, setLang }
}

// Stage 2 built only the QR login below; Stage 4 (this file) adds the
// authorized view on top of the same page -- see
// C:\Users\Abilbayev.Alikhan\.claude\plans\smooth-wishing-pumpkin.md.
export default function PlannerPage() {
  const params = useParams<{ slug: string }>()
  const slug = params.slug
  const { theme, setTheme, lang, setLang } = usePlannerPrefs()

  const [checking, setChecking] = useState(true)
  const [authed, setAuthed] = useState<{ salonName: string } | null>(null)
  const [login, setLogin] = useState<LoginState | null>(null)
  // Ключ строки, а не текст: язык экрана применяется уже после первой попытки входа.
  const [error, setError] = useState<keyof typeof STRINGS['ru'] | null>(null)
  // Есть ли на этом устройстве вход в invoices.kz. Без него кнопка кабинета ведёт на /login.
  const [cabinetToken, setCabinetToken] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    supabase.auth.getSession()
      .then(({ data }) => { if (alive) setCabinetToken(data.session?.access_token ?? null) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  // Код ответа, 0 без связи.
  async function enterViaCabinet(token: string) {
    const res = await fetch('/api/planner/session/cabinet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ slug }),
    }).catch(() => null)
    return res?.status ?? 0
  }

  async function loginViaCabinet() {
    const loginUrl = `/login?next=${encodeURIComponent(`/planner/${slug}`)}`
    setError(null)
    const status = cabinetToken ? await enterViaCabinet(cabinetToken) : 401
    if (status === 200) void checkSession()
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- полной загрузкой, как и возврат с /login
    else if (status === 401) window.location.assign(loginUrl)
    else setError(status === 404 ? 'notYourSalon' : 'loginFailed')
  }

  // Сразу после входа на /login (метка в адресе) открываем планировщик сами: ровно одна попытка,
  // метка стирается до неё. null: метки или входа нет.
  async function enterAfterLogin() {
    if (window.location.search !== PLANNER_LOGIN_RETURN) return null
    window.history.replaceState(null, '', window.location.pathname)
    const token = await supabase.auth.getSession().then(({ data }) => data.session?.access_token, () => undefined)
    return token ? enterViaCabinet(token) : null
  }

  async function startLogin() {
    setError(null)
    const res = await fetch('/api/planner/login/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug }),
    })
    const data = await res.json()
    if (!res.ok) {
      setError(data.error === 'not_found' ? 'salonNotFound' : 'loginFailed')
      return
    }
    const qrDataUrl = await QRCode
      .toDataURL(`https://t.me/${data.botUsername}?start=planner_${data.code}`, { width: 220, margin: 1 })
      .catch(() => null)
    setLogin({ code: data.code, botUsername: data.botUsername, qrDataUrl })
  }

  async function checkSession() {
    const res = await fetch('/api/planner/session')
    if (res.ok) {
      const data = await res.json()
      setAuthed({ salonName: data.salonName })
      setLogin(null)
    } else {
      setAuthed(null)
      await startLogin()
    }
    setChecking(false)
  }

  useEffect(() => {
    if (!slug) return
    void enterAfterLogin().then(async status => {
      await checkSession()
      if (status === null || status === 200) return
      if (status === 401) setCabinetToken(null)
      setError(status === 404 ? 'notYourSalon' : 'loginFailed')
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  // Опрос без ограничения на число попыток -- стабильное состояние этого
  // экрана (планшет на ресепшене) это и есть "сидеть на этой странице",
  // в отличие от разового платёжного QR, который логично бросать ждать
  // через N минут.
  useEffect(() => {
    if (!login) return
    const interval = setInterval(async () => {
      const res = await fetch(`/api/planner/login/status?code=${login.code}`)
      const data = await res.json()
      if (data.status === 'confirmed') {
        clearInterval(interval)
        void checkSession()
      } else if (data.status === 'expired') {
        clearInterval(interval)
        void startLogin()
      }
    }, 3000)
    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [login?.code])

  if (checking) {
    return (
      <main className="planner-shell plnr-page min-h-screen flex items-center justify-center text-sm plnr-text-2" data-planner-theme={theme}>
        {t(lang, 'loading')}
      </main>
    )
  }

  if (authed) {
    return <PlannerDashboard salonName={authed.salonName} theme={theme} setTheme={setTheme} lang={lang} setLang={setLang} onLoginExpired={checkSession} />
  }

  return (
    <main className="planner-shell plnr-page min-h-screen flex items-center justify-center p-6" data-planner-theme={theme}>
      {/* На телефоне кнопка первая, QR ниже: свой же экран телефон не отсканирует. Шире 640 px порядок прежний. */}
      <div className="max-w-sm w-full text-center flex flex-col gap-4">
        <h1 className="text-lg font-semibold max-sm:-order-3">{t(lang, 'loginTitle')}</h1>
        <p className="text-sm plnr-text-2 max-sm:pt-4">{t(lang, 'loginBody')}</p>
        {error && <div role="alert" className="text-sm text-red-400 max-sm:-order-2">{t(lang, error)}</div>}
        {login?.qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- data: URL, next/image тут не помогает
          <img src={login.qrDataUrl} alt={t(lang, 'qrAlt')} className="mx-auto rounded-xl bg-white p-3" />
        ) : (
          <div className="text-sm plnr-text-3">{t(lang, 'qrPreparing')}</div>
        )}
        <div className="space-y-2 sm:pt-2 max-sm:-order-1">
          {cabinetToken && <p className="text-xs plnr-text-3">{t(lang, 'cabinetLoginHint')}</p>}
          {!cabinetToken && <p className="text-xs plnr-text-3 max-sm:hidden">{t(lang, 'cabinetSharedHint')}</p>}
          <button
            type="button"
            onClick={() => void loginViaCabinet()}
            className="plnr-accent w-full min-h-11 rounded-lg px-4 py-2.5 text-sm font-medium"
          >
            {t(lang, 'cabinetLogin')}
          </button>
        </div>
      </div>
    </main>
  )
}

const CHANNEL_LABEL: Record<string, string> = {
  // Brand names and borrowed technical terms -- identical in ru and kk,
  // no translation table needed.
  whatsapp: 'WhatsApp', instagram: 'Instagram', telegram: 'Telegram', website: 'сайт', api: 'API',
}

function localeFor(lang: Lang) {
  return lang === 'kk' ? 'kk-KZ' : 'ru-KZ'
}
function fmtDateTime(iso: string, lang: Lang) {
  return localizeDate(new Date(iso), localeFor(lang), { timeZone: 'Asia/Almaty', dateStyle: 'medium', timeStyle: 'short' })
}
function fmtDay(iso: string, lang: Lang) {
  const s = localizeDate(new Date(iso), localeFor(lang), { timeZone: 'Asia/Almaty', weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}
function fmtTime(iso: string, lang: Lang) {
  return localizeDate(new Date(iso), localeFor(lang), { timeZone: 'Asia/Almaty', hour: '2-digit', minute: '2-digit' })
}
// Group key in Almaty local time (fixed +05:00, same convention as the
// rest of this feature) -- a plain shift-then-slice, not a tz library.
function dayKey(iso: string) {
  return new Date(new Date(iso).getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

// Колонки таблицы дня: src/lib/planner/bookingForm.ts buildDayColumns (только мастера с записями
// в этот день, каждый один раз; замечания основателя 28.12).
type ColumnDef = { key: string; label: string; category: string | null }

// Consecutive columns sharing the same (non-null) category collapse into
// one spanning header cell, matching the reference layout -- an
// uncategorized master or the "no master" bucket each get their own
// single-column run with no category label above them.
function categoryRuns(columns: ColumnDef[]): { category: string | null; span: number }[] {
  const runs: { category: string | null; span: number }[] = []
  for (const col of columns) {
    const last = runs[runs.length - 1]
    if (last && last.category === col.category && col.category !== null) last.span++
    else runs.push({ category: col.category, span: 1 })
  }
  return runs
}

// One cell's booking block -- compact card, service + client name only.
// The whole card is the tap target (opens BookingActionsModal below), not
// stacked inline buttons -- doesn't fit next to other same-time bookings.
function CompactBookingCard({ booking: b, lang, onOpen }: { booking: Booking; lang: Lang; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${b.service_name} — ${b.client_name || t(lang, 'noName')}`}
      className={`w-full text-left plnr-card rounded-md px-1.5 py-1 mb-1 text-[11px] leading-tight border-l-[3px] ${b.status === 'cancelled' ? 'opacity-50 line-through' : ''}`}
      style={{ borderLeftColor: b.status === 'cancelled' ? '#ef4444' : b.status === 'completed' ? '#22c55e' : '#3b82f6' }}
    >
      <div className="font-medium truncate">{b.service_name}</div>
      <div className="plnr-text-2 truncate">{b.client_name || t(lang, 'noName')}</div>
    </button>
  )
}

// One day's schedule as a real <table> -- founder: hide fully-empty hour
// slots entirely (only rows for times that actually have a booking; a new
// booking at a new time just adds a row) and give every column a real
// closing border. A <table> with border-collapse gets clean, uniform
// borders on every edge (including the last column's right edge, which a
// manually-bordered div grid kept missing) basically for free, and
// table-layout:fixed + an unset <col> per data column makes them share
// the full available width evenly, however many there are.
function DayTable({ dayBookings, roster, lang, onOpen }: {
  dayBookings: Booking[]
  roster: SalonRoster
  lang: Lang
  onOpen: (b: Booking) => void
}) {
  const columns = buildDayColumns(roster, dayBookings, t(lang, 'unassigned'))
  const runs = categoryRuns(columns)
  const hasCategories = columns.some(c => c.category)
  const times = Array.from(new Set(dayBookings.map(b => fmtTime(b.starts_at, lang)))).sort()
  const cellMap = new Map<string, Booking[]>()
  for (const b of dayBookings) {
    const key = `${fmtTime(b.starts_at, lang)}|${b.master_name || t(lang, 'unassigned')}`
    if (!cellMap.has(key)) cellMap.set(key, [])
    cellMap.get(key)!.push(b)
  }

  return (
    <div className="overflow-x-auto">
      {/* Ширина по числу колонок: с одним мастером таблица не шире экрана телефона. */}
      <table className="w-full" style={{ tableLayout: 'fixed', borderCollapse: 'collapse', minWidth: 64 + columns.length * 140 }}>
        <colgroup>
          <col style={{ width: 64 }} />
          {columns.map(col => <col key={col.key} />)}
        </colgroup>
        <thead>
          {hasCategories && (
            <tr>
              <th className="plnr-border border" />
              {runs.map((run, i) => (
                <th key={i} colSpan={run.span} className="plnr-border border text-xs font-semibold plnr-text-2 px-2 py-1 truncate">
                  {run.category || ' '}
                </th>
              ))}
            </tr>
          )}
          <tr>
            <th className="plnr-border border" />
            {columns.map(col => (
              <th key={col.key} className="plnr-border border text-xs font-medium plnr-text px-2 py-1.5 truncate">
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {times.map(time => (
            <tr key={time}>
              <td className="plnr-border border text-xs plnr-text-2 px-2 py-1.5 whitespace-nowrap align-top">{time}</td>
              {columns.map(col => {
                const cellBookings = cellMap.get(`${time}|${col.key}`) || []
                return (
                  <td key={col.key} className="plnr-border border align-top p-1">
                    {cellBookings.map(b => (
                      <CompactBookingCard key={b.id} booking={b} lang={lang} onOpen={() => onOpen(b)} />
                    ))}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const WEEKDAY_HEADERS: Record<Lang, string[]> = {
  ru: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
  kk: ['Дс', 'Сс', 'Ср', 'Бс', 'Жм', 'Сб', 'Жс'],
}

// Left-side date picker -- founder's ask: browse history as well as
// upcoming bookings, not just the next two weeks. Yellow dot = a past day
// that had bookings, green dot = today or a future day with bookings, no
// dot = nothing that day. Selecting a day drives DayTable above.
function MiniCalendar({ lang, selectedKey, onSelect, byDay, todayKey }: {
  lang: Lang
  selectedKey: string
  onSelect: (key: string) => void
  byDay: Map<string, Booking[]>
  todayKey: string
}) {
  const initial = new Date(`${selectedKey}T00:00:00`)
  const [viewYear, setViewYear] = useState(initial.getFullYear())
  const [viewMonth, setViewMonth] = useState(initial.getMonth())

  const monthLabel = localizeDate(new Date(viewYear, viewMonth, 1), localeFor(lang), { month: 'long', year: 'numeric' })
  const firstOfMonth = new Date(viewYear, viewMonth, 1)
  const startOffset = (firstOfMonth.getDay() + 6) % 7 // Monday-first
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array(startOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]

  function goPrevMonth() {
    if (viewMonth === 0) { setViewMonth(11); setViewYear(y => y - 1) } else setViewMonth(m => m - 1)
  }
  function goNextMonth() {
    if (viewMonth === 11) { setViewMonth(0); setViewYear(y => y + 1) } else setViewMonth(m => m + 1)
  }

  return (
    <div className="plnr-card rounded-xl p-3 w-full lg:w-[260px] shrink-0">
      <div className="flex items-center justify-between mb-2">
        <button type="button" onClick={goPrevMonth} className="plnr-quiet w-7 h-7 rounded-md flex items-center justify-center text-sm">‹</button>
        <div className="text-xs font-medium capitalize">{monthLabel}</div>
        <button type="button" onClick={goNextMonth} className="plnr-quiet w-7 h-7 rounded-md flex items-center justify-center text-sm">›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAY_HEADERS[lang].map(w => <div key={w} className="text-[10px] plnr-text-3 py-1">{w}</div>)}
        {cells.map((day, i) => {
          if (day === null) return <div key={i} />
          const key = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const hasBookings = (byDay.get(key)?.length ?? 0) > 0
          const isSelected = key === selectedKey
          const isToday = key === todayKey
          const dotColor = hasBookings ? (key < todayKey ? 'bg-yellow-500' : 'bg-green-500') : ''
          return (
            <button
              key={i}
              type="button"
              onClick={() => onSelect(key)}
              className={`relative text-xs rounded-md py-1.5 ${isSelected ? 'plnr-accent' : isToday ? 'plnr-quiet font-semibold' : ''}`}
            >
              {day}
              {dotColor && !isSelected && <span className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${dotColor}`} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Tapping a card opens this instead of always-visible action buttons (see
// TimelineBookingCard's own comment) -- reuses the same
// message/reschedule/cancel handlers PlannerDashboard already had for the
// old flat list.
function BookingActionsModal({ booking: b, lang, onClose, onMessage, onReschedule, onCancel }: {
  booking: Booking
  lang: Lang
  onClose: () => void
  onMessage: (() => void) | null
  onReschedule: () => void
  onCancel: () => void
}) {
  return (
    <ModalShell title={b.service_name} lang={lang} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div>
          <div className="plnr-text-2">{fmtDateTime(b.starts_at, lang)}{b.master_name ? ` · ${b.master_name}` : ''}</div>
          <div>{b.client_name || t(lang, 'noName')}{b.client_phone ? `, ${b.client_phone}` : ''}</div>
        </div>
        {b.status === 'cancelled' ? (
          <div className="text-red-400">{t(lang, 'cancelled')}</div>
        ) : (
          <div className="flex flex-col gap-2">
            {b.status === 'completed' && (
              <div className="text-green-500">{t(lang, 'visitDone')}{b.amount ? ` · ${Number(b.amount).toLocaleString('ru-RU')} ₸` : ''}</div>
            )}
            {onMessage && (
              <button onClick={onMessage} className="text-left plnr-quiet rounded-lg px-3 py-2">
                {t(lang, 'message')}
              </button>
            )}
            {b.status !== 'completed' && (
              <>
                <button onClick={onReschedule} className="text-left plnr-quiet rounded-lg px-3 py-2">
                  {t(lang, 'reschedule')}
                </button>
                <button onClick={onCancel} className="text-left plnr-quiet rounded-lg px-3 py-2">
                  {t(lang, 'cancel')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  )
}

type ClientHistoryEntry = { id: string; serviceName: string; masterName: string | null; startsAt: string; status: string }
type Client = {
  phone: string
  name: string | null
  visitCount: number
  lastVisitAt: string | null
  isRegular: boolean
  history: ClientHistoryEntry[]
}

// Initials for the avatar circle -- "Алихан Абильбаев" -> "АА". No photo
// source exists (or ever will, for a phone-collected client), so an
// initials avatar carries the visual weight a blank row otherwise has
// nothing to anchor on.
function initials(name: string | null): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || '?'
}

function ClientAvatar({ name, size = 40 }: { name: string | null; size?: number }) {
  return (
    <div
      className="plnr-accent-soft rounded-full flex items-center justify-center font-semibold shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </div>
  )
}

function RegularBadge({ lang }: { lang: Lang }) {
  return (
    <span className="plnr-success-soft text-[10px] font-medium rounded-full px-2 py-0.5 shrink-0 inline-flex items-center gap-1">
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--p-success)' }} />
      {t(lang, 'regularBadge')}
    </span>
  )
}

// Founder's ask 19.09.2026: assess return rate/loyalty from real visit
// history, not a manually-set flag -- "Постоянный" comes straight from
// /api/planner/clients' own visit count (REGULAR_VISIT_THRESHOLD there),
// this just renders it.
function ClientsList({ clients, lang, onOpen }: { clients: Client[]; lang: Lang; onOpen: (c: Client) => void }) {
  if (clients.length === 0) return <div className="text-sm plnr-text-3">{t(lang, 'noClients')}</div>
  return (
    <div className="space-y-2">
      {clients.map(c => (
        <button
          key={c.phone}
          type="button"
          onClick={() => onOpen(c)}
          className="w-full text-left plnr-card plnr-border border rounded-xl p-3.5 flex items-center gap-3 hover:shadow-sm transition-shadow"
        >
          <ClientAvatar name={c.name} />
          <div className="min-w-0 flex-1">
            <div className="font-semibold truncate flex items-center gap-2">
              {c.name || t(lang, 'noName')}
              {c.isRegular && <RegularBadge lang={lang} />}
            </div>
            <div className="text-sm plnr-text-2 truncate">{c.phone || t(lang, 'noPhone')}</div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-sm font-semibold">{c.visitCount}</div>
            <div className="text-xs plnr-text-3">{t(lang, 'visitsCount')}</div>
            {c.lastVisitAt && <div className="text-[11px] plnr-text-3 mt-0.5">{fmtDateTime(c.lastVisitAt, lang)}</div>}
          </div>
        </button>
      ))}
    </div>
  )
}

// Stage 5 of the salon booking planner plan -- "приятный бонус" per the
// founder's own framing, built on the already-tested buildAnalyticsSummary
// aggregator. Weekly bars are relative to the busiest week in the returned
// window, not to a fixed scale, so a quiet salon's chart still reads.
function AnalyticsPanel({ summary, lang }: { summary: AnalyticsSummary; lang: Lang }) {
  if (summary.totalBookings === 0) return <div className="text-sm plnr-text-3">{t(lang, 'analyticsNoData')}</div>

  const maxWeekly = Math.max(1, ...summary.weekly.map(w => w.total))
  const cancellationPct = Math.round(summary.cancellationRate * 100)

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2">
        <div className="plnr-card-2 rounded-lg p-3 text-center">
          <div className="text-2xl font-semibold">{summary.totalBookings}</div>
          <div className="text-xs plnr-text-3">{t(lang, 'analyticsTotalBookings')}</div>
        </div>
        <div className="plnr-card-2 rounded-lg p-3 text-center">
          <div className="text-2xl font-semibold">{cancellationPct}%</div>
          <div className="text-xs plnr-text-3">{t(lang, 'analyticsCancellationRate')}</div>
        </div>
      </div>

      <div>
        <div className="text-sm font-medium plnr-text-2 mb-2">{t(lang, 'analyticsWeekly')}</div>
        <div className="space-y-1.5">
          {summary.weekly.map(w => (
            <div key={w.weekStart} className="flex items-center gap-2.5">
              <div className="w-20 shrink-0 text-xs plnr-text-3">
                {localizeDate(new Date(`${w.weekStart}T00:00:00+05:00`), localeFor(lang), { timeZone: 'Asia/Almaty', day: 'numeric', month: 'short' })}
              </div>
              <div className="flex-1 plnr-card-2 rounded h-5 overflow-hidden">
                <div className="h-full plnr-accent" style={{ width: `${Math.max(6, (w.total / maxWeekly) * 100)}%` }} />
              </div>
              <div className="w-24 shrink-0 text-xs plnr-text-3 text-right">
                {w.total} {t(lang, 'analyticsBookingsSuffix')}{w.cancelled > 0 ? ` (−${w.cancelled})` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="text-sm font-medium plnr-text-2 mb-2">{t(lang, 'analyticsByMaster')}</div>
        <div className="space-y-1.5">
          {summary.byMaster.map(m => (
            <div key={m.masterName || '—'} className="flex items-center justify-between plnr-card-2 rounded-lg px-3 py-2">
              <div className="text-sm truncate">{m.masterName || t(lang, 'unassigned')}</div>
              <div className="text-xs plnr-text-3 shrink-0">
                {m.total} {t(lang, 'analyticsBookingsSuffix')}{m.cancelled > 0 ? ` (−${m.cancelled})` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function ClientProfileModal({ client: c, lang, onClose }: { client: Client; lang: Lang; onClose: () => void }) {
  return (
    <ModalShell title={c.name || t(lang, 'noName')} lang={lang} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex items-center gap-3">
          <ClientAvatar name={c.name} size={48} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="font-semibold truncate">{c.name || t(lang, 'noName')}</div>
              {c.isRegular && <RegularBadge lang={lang} />}
            </div>
            <div className="plnr-text-2 truncate">{c.phone || t(lang, 'noPhone')}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="plnr-card-2 rounded-lg p-2.5 text-center">
            <div className="text-lg font-semibold">{c.visitCount}</div>
            <div className="text-xs plnr-text-3">{t(lang, 'visitsCount')}</div>
          </div>
          <div className="plnr-card-2 rounded-lg p-2.5 text-center flex flex-col justify-center">
            <div className="text-sm font-medium truncate">{c.lastVisitAt ? fmtDateTime(c.lastVisitAt, lang) : '—'}</div>
            <div className="text-xs plnr-text-3">{t(lang, 'lastVisit')}</div>
          </div>
        </div>
        <div>
          <div className="text-xs font-medium plnr-text-2 mb-2">{t(lang, 'visitHistory')}</div>
          <div className="max-h-64 overflow-y-auto space-y-2.5">
            {c.history.map(h => (
              <div key={h.id} className="flex items-start gap-2.5">
                <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${h.status === 'cancelled' ? 'plnr-danger-dot' : 'plnr-accent-dot'}`} />
                <div className={`min-w-0 flex-1 ${h.status === 'cancelled' ? 'opacity-60 line-through' : ''}`}>
                  <div className="font-medium truncate">{h.serviceName}{h.masterName ? ` — ${h.masterName}` : ''}</div>
                  <div className="text-xs plnr-text-2">{fmtDateTime(h.startsAt, lang)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </ModalShell>
  )
}

const THEME_ORDER: Theme[] = ['light', 'dark', 'auto']
const THEME_ICON: Record<Theme, string> = { light: '☀', dark: '☾', auto: '◐' }
const THEME_KEY: Record<Theme, keyof typeof STRINGS['ru']> = { light: 'themeLight', dark: 'themeDark', auto: 'themeAuto' }

function PlannerDashboard({ salonName, theme, setTheme, lang, setLang, onLoginExpired }: {
  salonName: string
  theme: Theme
  setTheme: (v: Theme) => void
  lang: Lang
  setLang: (v: Lang) => void
  // Сервер ответил 401: страница проверяет вход и, если он истёк, показывает экран входа.
  onLoginExpired: () => Promise<void>
}) {
  const [agenda, setAgenda] = useState<Agenda>(EMPTY_AGENDA)
  const { drafts, bookings, services, masters, masterCategories, crmLinked, nextStep, nowMs, servicePrices, serviceMinutes, soundAvailable } = agenda
  const loading = !agenda.loaded
  const [hintHidden, setHintHidden] = useState(false)
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  // Ошибка по заявке: показывается в её карточке или в открытом окне, а если заявки уже нет, вверху.
  const [draftError, setDraftError] = useState<{ id: string; text: string } | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const decidingRef = useRef(new Set<string>())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [showAddForm, setShowAddForm] = useState(false)
  const [messageFor, setMessageFor] = useState<Booking | null>(null)
  const [rescheduleFor, setRescheduleFor] = useState<Booking | null>(null)
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null)
  // «Сегодня» сдвигает опрос: экран живёт без перезагрузки и в полночь остался бы на вчерашнем дне.
  const [todayKey, setTodayKey] = useState(() => dayKey(new Date().toISOString()))
  // null: человек день не выбирал (или выбрал сегодняшний), таблица идёт за «сегодня».
  const [pickedDateKey, setPickedDateKey] = useState<string | null>(null)
  const selectedDateKey = pickedDateKey ?? todayKey
  const [activeTab, setActiveTab] = useState<'schedule' | 'clients' | 'analytics'>('schedule')
  const [clients, setClients] = useState<Client[]>([])
  const [clientsLoaded, setClientsLoaded] = useState(false)
  const [clientsLoading, setClientsLoading] = useState(false)
  const [selectedClient, setSelectedClient] = useState<Client | null>(null)
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null)
  const [analyticsLoaded, setAnalyticsLoaded] = useState(false)
  const [analyticsLoading, setAnalyticsLoading] = useState(false)

  // Lazy: the clients tab reads all-time history (no date window, unlike
  // /api/planner/bookings), a separate and heavier query nobody pays for
  // unless they actually open this tab.
  const loadClients = useCallback(async () => {
    setClientsLoading(true)
    const res = await fetch('/api/planner/clients')
    if (res.ok) setClients((await res.json()).clients || [])
    setClientsLoading(false)
    setClientsLoaded(true)
  }, [])

  function openClientsTab() {
    setActiveTab('clients')
    if (!clientsLoaded) void loadClients()
  }

  // Same lazy pattern as the clients tab -- Stage 5, "приятный бонус",
  // nobody pays for this aggregation unless they open the tab.
  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true)
    const res = await fetch('/api/planner/analytics')
    if (res.ok) setAnalytics(await res.json())
    setAnalyticsLoading(false)
    setAnalyticsLoaded(true)
  }, [])

  function openAnalyticsTab() {
    setActiveTab('analytics')
    if (!analyticsLoaded) void loadAnalytics()
  }

  // Заявки и записи обновляются сами (просьба основателя 29.12): правила в src/lib/planner/autoRefresh.ts.
  const refresherRef = useRef<AutoRefresh | null>(null)
  const rootRef = useRef<HTMLElement>(null)
  const restoreScrollRef = useRef<(() => void) | null>(null)
  const cardsMovedAtRef = useRef(-Infinity)
  const onLoginExpiredRef = useRef(onLoginExpired)
  useEffect(() => { onLoginExpiredRef.current = onLoginExpired })

  // Звук новой заявки (просьба основателя 29.12). null: звука на этом экране нет.
  const [arrivals] = useState(trackArrivals)
  const soundRef = useRef<PlannerSound | null>(null)
  const [soundState, setSoundState] = useState<SoundState | null>(null)
  // Свежая заявка в первом же списке: звук тогда ещё не запущен, прозвонит при запуске.
  const ringAtStartRef = useRef(-Infinity)
  useEffect(() => {
    if (!soundAvailable) return
    const sound = startPlannerSound(setSoundState)
    soundRef.current = sound
    if (Date.now() - ringAtStartRef.current < 30_000) sound.ring()
    return () => {
      soundRef.current = null
      sound.stop()
      setSoundState(null)
    }
  }, [soundAvailable])

  useEffect(() => {
    let shown = EMPTY_AGENDA
    const source = agendaSource()
    const refresher = startAutoRefresh({
      load: source.load,
      apply: (data, { background }) => {
        source.applied(data)
        try {
          if (arrivals.hasNew(data)) {
            if (soundRef.current) soundRef.current.ring()
            else ringAtStartRef.current = Date.now()
          }
        } catch { /* звук расписанию не помеха */ }
        setTodayKey(dayKey(new Date().toISOString()))
        const next = mergeAgenda(shown, data, { background, nowMs: Date.now() })
        if (next === shown) return
        if (next.nextStep && next.nextStep.key !== shown.nextStep?.key) {
          try { if (localStorage.getItem(`planner_hint_hidden_${next.nextStep.key}`) === '1') setHintHidden(true) } catch { /* приватный режим */ }
        }
        if (background && shown.loaded) cardsMovedAtRef.current = Date.now()
        shown = next
        if (background) restoreScrollRef.current = holdScroll(rootRef.current)
        setAgenda(next)
      },
      onUnauthorized: () => onLoginExpiredRef.current(),
      pollHidden: () => soundRef.current?.pollsHidden() ?? false,
    })
    refresherRef.current = refresher
    return () => refresher.stop()
  }, [arrivals])

  useLayoutEffect(() => {
    restoreScrollRef.current?.()
    restoreScrollRef.current = null
  }, [agenda])

  // Любое действие с заявкой или записью: пока оно идёт, фон молчит, после него данные свежие.
  const runAction: RunAction = action => (refresherRef.current ? refresherRef.current.act(action) : action(new AbortController().signal))

  function hideHint() {
    setHintHidden(true)
    if (!nextStep) return
    try { localStorage.setItem(`planner_hint_hidden_${nextStep.key}`, '1') } catch { /* приватный режим: скрыто до перезагрузки */ }
  }

  // Соседнее действие могло начаться раньше, чем закончилось это: его кнопки не отпускаем.
  function releaseBusy(id: string) {
    setBusyId(prev => (prev === id ? null : prev))
  }

  // Кнопки карточки. Мастера подтверждает сотрудник (решение основателя 31.12): в салоне с мастерами всегда
  // окно выбора, даже когда мастер в заявке есть, ведь агент мог понять клиента неверно.
  // Отклонение переспрашиваем: клиент об отказе не узнает, и вернуть заявку нельзя.
  function pressDraft(d: Draft, action: 'approve' | 'reject') {
    if (cardsJustMoved(cardsMovedAtRef.current)) return
    setDraftError(null)
    if (action === 'reject') setAsk({ kind: 'reject', id: d.id })
    else if (masters.length > 0) setAsk({ kind: 'master', id: d.id, seen: draftKey(d), picked: null, options: null, busy: [] })
    else void decideDraft(d, action)
  }

  async function decideDraft(d: Draft, action: 'approve' | 'reject', masterName?: string) {
    const id = d.id
    if (decidingRef.current.has(id)) return
    decidingRef.current.add(id)
    setBusyId(id)
    setError(null)
    setDraftError(null)
    await runAction(async signal => {
      const res = await fetch('/api/planner/booking-drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // seen: заявка, какой её видит сотрудник. Клиент успел её изменить: сервер не подтвердит (draft_changed).
        body: JSON.stringify({ draftId: id, action, masterName, seen: action === 'approve' ? { masterName: d.master_name, notes: d.notes } : undefined }),
        signal,
      }).catch(() => null)
      if (res?.ok) setAsk(prev => (prev?.kind === 'master' && prev.id === id ? null : prev))
      else draftFailed(d, await readJson(res), masterName !== undefined)
    })
    decidingRef.current.delete(id)
    releaseBusy(id)
  }

  // Заявка не подтверждена. Дело в мастере: предлагаем выбрать другого, решает code ответа, а не текст.
  function draftFailed(d: Draft, data: { code?: string; error?: string; masters?: string[]; conflict?: Partial<MasterConflict> }, chosen: boolean) {
    const { code } = data
    const badMaster = code === 'unknown_master' || code === 'master_not_for_service'
    const text = code === 'draft_changed' ? t(lang, 'draftChanged')
      : badMaster ? t(lang, 'masterNotFit')
      : code === 'master_required' ? t(lang, 'chooseMaster')
      : busyErrorText(data, lang) || data.error || t(lang, 'decideFailed')
    setDraftError({ id: d.id, text })
    const options = data.masters?.length ? data.masters : null
    const busy = code === 'master_busy' && data.conflict?.masterName ? [data.conflict.masterName] : []
    if (chosen) {
      // Этот мастер не прошёл: сами никого не отмечаем. Заявка изменилась: отметка по новой заявке.
      const picked = code === 'draft_changed' ? null : badMaster || code === 'master_required' || code === 'master_busy' ? '' : undefined
      if (picked !== undefined) setAsk(prev => (prev?.kind === 'master' && prev.id === d.id ? { ...prev, seen: draftKey(d), picked, options: options ?? prev.options, busy: [...prev.busy, ...busy] } : prev))
    } else if (code === 'master_required' && options) {
      setAsk({ kind: 'master', id: d.id, seen: draftKey(d), picked: null, options, busy })
    }
  }

  // Из кого выбирать: список сервера, иначе кто делает услугу, иначе все мастера салона.
  function draftMasters(d: Draft, fromServer: string[] | null): string[] {
    if (fromServer) return fromServer
    const doers = mastersForService({ services, masters, masterCategories }, d.service_name)
    return doers.length > 0 ? doers : masters
  }
  // Только подсказка в списке: запись по этой же заявке могла уже создаться, решает сервер.
  const masterBusyFor = (d: Draft, masterName: string) =>
    !!findMasterConflict(bookings, { masterName, startsAt: d.starts_at, minutes: bookingMinutes(d, serviceMinutes) }, serviceMinutes)

  async function cancelBooking(id: string) {
    setBusyId(id)
    setError(null)
    await runAction(async signal => {
      const res = await fetch(`/api/planner/bookings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
        signal,
      }).catch(() => null)
      if (!res?.ok) setError((await readJson(res)).error || t(lang, 'cancelFailed'))
    })
    releaseBusy(id)
  }

  // Evening reconciliation: past bookings nobody has marked yet. Only for a
  // salon linked to a CRM organization (the sum feeds a draft sale there).
  const unconfirmed = crmLinked
    ? bookings.filter(b => b.status === 'confirmed' && new Date(b.starts_at).getTime() < nowMs)
    : []

  function suggestedAmount(b: Booking): string {
    const typed = amounts[b.id]
    if (typed !== undefined) return typed
    const p = servicePrices[serviceKey(b.service_name)]
    return p ? String(p) : ''
  }

  function pressVisit(b: Booking, came: boolean) {
    if (cardsJustMoved(cardsMovedAtRef.current)) return
    setError(null)
    if (!came) setAsk({ kind: 'noShow', booking: b })
    else if (Number(suggestedAmount(b).replace(',', '.')) > 0) void markVisit(b, true)
    else setError(t(lang, 'reconAmountNeeded'))
  }

  async function markVisit(b: Booking, came: boolean) {
    setError(null)
    setBusyId(b.id)
    await runAction(async signal => {
      const res = await fetch(`/api/planner/bookings/${b.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(came ? { status: 'completed', amount: suggestedAmount(b) } : { status: 'cancelled' }),
        signal,
      }).catch(() => null)
      if (!res?.ok) setError((await readJson(res)).error || t(lang, 'reconFailed'))
    })
    releaseBusy(b.id)
  }

  const byDay = new Map<string, Booking[]>()
  for (const b of bookings) {
    const k = dayKey(b.starts_at)
    if (!byDay.has(k)) byDay.set(k, [])
    byDay.get(k)!.push(b)
  }
  const selectedBookings = byDay.get(selectedDateKey) || []
  const roster: SalonRoster = { services, masters, masterCategories }
  // Открытая карточка показывает свежую запись: её могли перенести или отменить с другого устройства.
  const openBooking = selectedBooking && (bookings.find(b => b.id === selectedBooking.id) ?? selectedBooking)
  const lostDraftError = draftError && !drafts.some(d => d.id === draftError.id) ? draftError.text : null

  // Открытый вопрос. Данные в нём свежие: заявку или запись могли решить на другом устройстве.
  function renderAsk() {
    if (!ask) return null
    const close = () => setAsk(null)
    if ('booking' in ask) {
      const b = bookings.find(x => x.id === ask.booking.id) ?? ask.booking
      if (b.status !== ask.booking.status) return null
      const noShow = ask.kind === 'noShow'
      return (
        <PlannerDialog
          key={`${ask.kind}-${b.id}`}
          title={t(lang, noShow ? 'reconNoShowConfirm' : 'confirmCancelPrompt')}
          backLabel={t(lang, 'back')}
          onClose={close}
          action={{ label: t(lang, noShow ? 'noShowYes' : 'cancelYes'), onClick: () => { close(); void (noShow ? markVisit(b, false) : cancelBooking(b.id)) } }}
        >
          <AskFacts service={b.service_name} master={b.master_name} startsAt={b.starts_at} name={b.client_name} phone={b.client_phone} lang={lang} />
        </PlannerDialog>
      )
    }
    const d = drafts.find(x => x.id === ask.id)
    if (!d) return <PlannerDialog key={`gone-${ask.id}`} title={t(lang, 'draftGone')} backLabel={t(lang, 'close')} onClose={close} />
    const facts = <AskFacts service={d.service_name} master={d.master_name} startsAt={d.starts_at} name={d.customer_name} phone={d.customer_phone} notes={d.notes} lang={lang} />
    if (ask.kind === 'reject') {
      return (
        <PlannerDialog
          key={`reject-${d.id}`}
          title={t(lang, 'rejectPrompt')}
          backLabel={t(lang, 'back')}
          onClose={close}
          action={{ label: t(lang, 'rejectYes'), onClick: () => { close(); void decideDraft(d, 'reject') } }}
        >
          {facts}
        </PlannerDialog>
      )
    }
    // Клиент поменял заявку, пока выбирали мастера: прежний выбор к новой заявке не относится.
    const changed = draftKey(d) !== ask.seen
    const options = draftMasters(d, ask.options)
    const isBusy = (m: string) => ask.busy.includes(m) || masterBusyFor(d, m)
    // Сам сотрудник ещё не выбирал: отмечен мастер из заявки, если он свободен.
    const wanted = changed || ask.picked === null ? (d.master_name && !isBusy(d.master_name) ? d.master_name : '') : ask.picked
    const picked = options.includes(wanted) ? wanted : ''
    const problem = changed ? t(lang, 'draftChanged') : draftError?.id === d.id ? draftError.text : null
    return (
      <PlannerDialog
        key={`master-${d.id}`}
        title={t(lang, 'chooseMaster')}
        backLabel={t(lang, 'back')}
        onClose={close}
        action={{ label: t(lang, 'confirm'), disabled: !picked || busyId === d.id, onClick: () => { if (picked) void decideDraft(d, 'approve', picked) } }}
      >
        {facts}
        {problem && <div role="alert" className="text-red-400" style={busyTextStyle}>{problem}</div>}
        <div role="radiogroup" aria-label={t(lang, 'masterLabel')} className="plnr-masters">
          {options.map(m => (
            <label key={m}>
              <input
                type="radio"
                name="draft-master"
                checked={picked === m}
                onChange={() => { setAsk({ ...ask, seen: draftKey(d), picked: m }); setDraftError(null) }}
              />
              <span>{m}</span>
              {isBusy(m) && <span className={busyTextClass} style={busyTextStyle}>{t(lang, 'timeBusy')}</span>}
            </label>
          ))}
        </div>
      </PlannerDialog>
    )
  }

  return (
    <main ref={rootRef} className="planner-shell plnr-page min-h-screen" data-planner-theme={theme}>
      {/* Founder: "растягиваешь планировщик на всю станицу... все сжатым
          смотрится" -- widened from the original max-w-3xl (768px). Not
          uncapped: on an ultrawide monitor a bare w-full would stretch
          the draft cards/title into unreadably long lines, so a generous
          cap instead -- the calendar below scrolls its own overflow-x
          regardless of this wrapper's width. Title, switches and the
          add-booking CTA share one row (founder: don't spend a whole
          extra row on the switches) instead of two stacked ones. */}
      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 pt-3 pb-10 space-y-8">
        <div className={soundState ? 'plnr-head' : 'flex items-center justify-between gap-3 flex-wrap'}>
          <h1 className="text-lg font-semibold">{t(lang, 'plannerTitle')} — {salonName}</h1>
          {soundState && <SoundButton state={soundState} lang={lang} onToggle={on => soundRef.current?.setEnabled(on)} />}
          <div className={soundState ? 'plnr-head-controls' : 'flex items-center gap-2 flex-wrap'}>
            {/* Icon buttons sized ~36px, under DESIGN.md's usual 44px rule
                but within its own documented exception for a tight
                multi-button segmented control where blowing each one up
                would make the whole cluster disproportionate. */}
            <div className="flex items-center gap-0.5 plnr-quiet rounded-lg p-0.5">
              {THEME_ORDER.map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setTheme(v)}
                  title={t(lang, THEME_KEY[v])}
                  aria-label={t(lang, THEME_KEY[v])}
                  className={`w-9 h-9 flex items-center justify-center rounded-md text-sm ${theme === v ? 'plnr-accent' : ''}`}
                >
                  {THEME_ICON[v]}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5 plnr-quiet rounded-lg p-0.5">
              {(['ru', 'kk'] as const).map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setLang(v)}
                  className={`h-9 px-2.5 rounded-md text-xs font-medium ${lang === v ? 'plnr-accent' : ''}`}
                >
                  {v === 'ru' ? 'РУ' : 'ҚАЗ'}
                </button>
              ))}
            </div>
            <button
              onClick={() => setShowAddForm(true)}
              className="shrink-0 text-sm plnr-accent rounded-lg px-3 py-2"
            >
              + {t(lang, 'addBooking')}
            </button>
          </div>
        </div>

        {(error || lostDraftError) && <div role="alert" className="text-sm text-red-400 bg-red-950/40 rounded-lg p-3">{error || lostDraftError}</div>}

        {drafts.length > 0 && (
          <section>
            <h2 className="text-sm font-medium plnr-text-2 mb-2">{t(lang, 'draftsHeading')} ({drafts.length})</h2>
            <div className="space-y-3">
              {drafts.map(d => (
                <div key={d.id} data-scroll-anchor className="plnr-card rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-medium">{d.service_name} — {d.master_name || <span className="plnr-no-master">{t(lang, 'unassigned')}</span>}</div>
                    {d.channel && <div className="text-xs plnr-text-2 shrink-0">{CHANNEL_LABEL[d.channel] || d.channel}</div>}
                  </div>
                  <div className="text-sm plnr-text-2">{fmtDateTime(d.starts_at, lang)}</div>
                  <div className="text-sm plnr-text-2">{d.customer_name || t(lang, 'noName')}{d.customer_phone ? `, ${d.customer_phone}` : ''}</div>
                  <DraftNotesView notes={d.notes} name={d.customer_name} phone={d.customer_phone} />
                  {draftError?.id === d.id && !(ask?.kind === 'master' && ask.id === d.id) ? (
                    <div role="alert" className="text-sm text-red-400" style={busyTextStyle}>{draftError.text}</div>
                  ) : d.status === 'error' && d.error_message && (
                    <div className="text-sm text-red-400" style={busyTextStyle}>{t(lang, 'lastErrorPrefix')} {d.error_message}</div>
                  )}
                  <div className="flex gap-4 pt-1">
                    <button
                      // Пока расписание не пришло, мастеров салона не знаем, а подтверждать мимо выбора нельзя.
                      disabled={busyId === d.id || loading}
                      onClick={() => pressDraft(d, 'approve')}
                      className="text-sm plnr-accent disabled:opacity-50 rounded-lg px-4 min-h-11"
                    >
                      {t(lang, 'confirm')}
                    </button>
                    <button
                      disabled={busyId === d.id}
                      onClick={() => pressDraft(d, 'reject')}
                      className="text-sm plnr-quiet disabled:opacity-50 rounded-lg px-4 min-h-11"
                    >
                      {t(lang, 'reject')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {nextStep && !hintHidden && (
          <section className="plnr-card rounded-xl p-3 flex items-center gap-3 flex-wrap">
            <p className="text-sm min-w-0 flex-1 basis-56">{t(lang, 'hintAgent').replace('{n}', String(nextStep.count))}</p>
            <a href="/salon" className="text-sm font-medium underline underline-offset-2 min-h-11 inline-flex items-center">
              {t(lang, 'hintMore')}
            </a>
            <button type="button" onClick={hideHint} className="text-sm plnr-quiet rounded-lg px-3 min-h-11">
              {t(lang, 'hintHide')}
            </button>
          </section>
        )}

        {unconfirmed.length > 0 && (
          <section>
            <h2 className="text-sm font-medium plnr-text-2 mb-1">{t(lang, 'reconHeading')} ({unconfirmed.length})</h2>
            <p className="text-xs plnr-text-3 mb-2">{t(lang, 'reconHint')}</p>
            <div className="space-y-2">
              {unconfirmed.map(b => (
                <div key={b.id} data-scroll-anchor className="plnr-card rounded-xl p-3 flex items-center gap-3 flex-wrap">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="font-medium truncate">{b.service_name}{b.master_name ? ` — ${b.master_name}` : ''}</div>
                    <div className="text-sm plnr-text-2 truncate">
                      {fmtDateTime(b.starts_at, lang)} · {b.client_name || t(lang, 'noName')}{b.client_phone ? `, ${b.client_phone}` : ''}
                    </div>
                  </div>
                  <label className="flex items-center gap-1.5 text-sm plnr-text-2">
                    <span className="sr-only">{t(lang, 'reconAmount')}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder={t(lang, 'reconAmount')}
                      value={suggestedAmount(b)}
                      onChange={e => setAmounts(a => ({ ...a, [b.id]: e.target.value }))}
                      className="w-28 rounded-lg px-2.5 py-2 text-sm plnr-quiet tabular-nums"
                    />
                  </label>
                  <div className="flex gap-2">
                    <button
                      disabled={busyId === b.id}
                      onClick={() => pressVisit(b, true)}
                      className="text-sm plnr-accent disabled:opacity-50 rounded-lg px-3 py-2 min-h-[40px]"
                    >
                      {t(lang, 'reconCame')}
                    </button>
                    <button
                      disabled={busyId === b.id}
                      onClick={() => pressVisit(b, false)}
                      className="text-sm plnr-quiet disabled:opacity-50 rounded-lg px-3 py-2 min-h-[40px]"
                    >
                      {t(lang, 'reconNoShow')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section data-scroll-anchor>
          <div className="flex items-center gap-1 mb-3">
            <button
              type="button"
              onClick={() => setActiveTab('schedule')}
              className={`text-sm rounded-lg px-3 py-1.5 ${activeTab === 'schedule' ? 'plnr-accent' : 'plnr-quiet'}`}
            >
              {t(lang, 'tabSchedule')}
            </button>
            <button
              type="button"
              onClick={openClientsTab}
              className={`text-sm rounded-lg px-3 py-1.5 ${activeTab === 'clients' ? 'plnr-accent' : 'plnr-quiet'}`}
            >
              {t(lang, 'tabClients')}
            </button>
            <button
              type="button"
              onClick={openAnalyticsTab}
              className={`text-sm rounded-lg px-3 py-1.5 ${activeTab === 'analytics' ? 'plnr-accent' : 'plnr-quiet'}`}
            >
              {t(lang, 'tabAnalytics')}
            </button>
          </div>

          {activeTab === 'schedule' ? (
            loading ? (
              <div className="text-sm plnr-text-3">{t(lang, 'loading')}</div>
            ) : (
              // Calendar-driven single-day view, not every booked day stacked
              // at once -- founder's ask: a left-side date picker to browse
              // history as well as upcoming bookings (yellow = past day with
              // bookings, green = today/future with bookings).
              <div className="flex gap-4 items-start flex-wrap lg:flex-nowrap">
                {/* key: с новым месяцем календарь открывается на нём, а не на прошлом. */}
                <MiniCalendar key={todayKey.slice(0, 7)} lang={lang} selectedKey={selectedDateKey} onSelect={k => setPickedDateKey(k === todayKey ? null : k)} byDay={byDay} todayKey={todayKey} />
                <div className="flex-1 min-w-0 w-full">
                  <div className="text-xs uppercase tracking-wide plnr-text-3 mb-2">
                    {fmtDay(`${selectedDateKey}T00:00:00+05:00`, lang)}
                  </div>
                  {selectedBookings.length === 0 ? (
                    <div className="text-sm plnr-text-3">{t(lang, 'noBookings')}</div>
                  ) : (
                    <DayTable
                      dayBookings={selectedBookings}
                      roster={roster}
                      lang={lang}
                      onOpen={setSelectedBooking}
                    />
                  )}
                </div>
              </div>
            )
          ) : activeTab === 'clients' ? (
            clientsLoading ? (
              <div className="text-sm plnr-text-3">{t(lang, 'loading')}</div>
            ) : (
              <ClientsList clients={clients} lang={lang} onOpen={setSelectedClient} />
            )
          ) : analyticsLoading || !analytics ? (
            <div className="text-sm plnr-text-3">{t(lang, 'loading')}</div>
          ) : (
            <AnalyticsPanel summary={analytics} lang={lang} />
          )}
        </section>
      </div>

      {renderAsk()}
      {openBooking && (
        <BookingActionsModal
          booking={openBooking}
          lang={lang}
          onClose={() => setSelectedBooking(null)}
          onMessage={openBooking.conversation_id ? () => { setMessageFor(openBooking); setSelectedBooking(null) } : null}
          onReschedule={() => { setRescheduleFor(openBooking); setSelectedBooking(null) }}
          onCancel={() => { setSelectedBooking(null); setAsk({ kind: 'cancel', booking: openBooking }) }}
        />
      )}
      {selectedClient && (
        <ClientProfileModal client={selectedClient} lang={lang} onClose={() => setSelectedClient(null)} />
      )}
      {showAddForm && (
        <AddBookingModal
          lang={lang}
          roster={roster}
          bookings={bookings}
          serviceMinutes={serviceMinutes}
          initialDate={selectedDateKey}
          onClose={() => setShowAddForm(false)}
          runAction={runAction}
          onCreated={arrivals.ownBooking}
          onSaved={() => setShowAddForm(false)}
        />
      )}
      {messageFor && (
        <MessageModal booking={messageFor} lang={lang} onClose={() => setMessageFor(null)} onSent={() => setMessageFor(null)} />
      )}
      {rescheduleFor && (
        <RescheduleModal booking={rescheduleFor} bookings={bookings} serviceMinutes={serviceMinutes} lang={lang} onClose={() => setRescheduleFor(null)} runAction={runAction} onSaved={() => setRescheduleFor(null)} />
      )}
    </main>
  )
}

// Вопрос, на который ждём ответа. master: seen это заявка, какой её видел человек; options: список мастеров из
// ответа сервера (null: по списку салона); picked: кого отметил сотрудник (null: ещё не выбирал);
// busy: кого сервер назвал занятым.
type Ask =
  | { kind: 'reject'; id: string }
  | { kind: 'cancel' | 'noShow'; booking: Booking }
  | { kind: 'master'; id: string; seen: string; picked: string | null; options: string[] | null; busy: string[] }

const draftKey = (d: Draft) => JSON.stringify([d.service_name, d.master_name, d.starts_at, d.duration_minutes, d.customer_name, d.customer_phone, d.notes])

// О какой заявке или записи вопрос.
function AskFacts({ service, master, startsAt, name, phone, notes, lang }: {
  service: string
  master: string | null
  startsAt: string
  name: string | null
  phone: string | null
  notes?: string | null
  lang: Lang
}) {
  return (
    <div className="space-y-1">
      <div className="font-medium">{service} — {master || t(lang, 'unassigned')}</div>
      <div className="plnr-text-2">{fmtDateTime(startsAt, lang)}</div>
      <div className="plnr-text-2">{name || t(lang, 'noName')}{phone ? `, ${phone}` : ''}</div>
      <DraftNotesView notes={notes ?? null} name={name} phone={phone} />
    </div>
  )
}

// Подписи «Агент предлагал» и «Клиент писал» по-русски и на казахском экране: так они приходят из базы.
function DraftNotesView({ notes, name, phone }: { notes: string | null; name: string | null; phone: string | null }) {
  const parts = draftNotes(notes, name, phone)
  if (!parts) return notes ? <div className="text-sm plnr-text-2">{notes}</div> : null
  return (
    <>
      {parts.note && <div className="text-sm plnr-text-2 whitespace-pre-line">{parts.note}</div>}
      {parts.offered && <div className="text-sm plnr-text-2">Агент предлагал: {parts.offered}</div>}
      {parts.said.length > 0 && (
        <div className="text-sm plnr-text-2 space-y-1">
          <div>Клиент писал</div>
          {parts.said.map((line, i) => <div key={i} className="plnr-said">{line}</div>)}
        </div>
      )}
    </>
  )
}

const SOUND_TITLE = { on: 'soundOn', off: 'soundOff', checking: 'soundChecking', blocked: 'soundBlocked' } as const

// Кнопка звука новой заявки. Нажатой выглядит, только когда звук правда будет слышен: пока он проверяется или
// браузер его не даёт (blocked), нажатие включает, а не выключает.
// data-planner-sound: по этой метке plannerSound.ts узнаёт кнопку среди касаний экрана.
function SoundButton({ state, lang, onToggle }: { state: SoundState; lang: Lang; onToggle: (on: boolean) => void }) {
  const on = state === 'on'
  const blocked = state === 'blocked'
  return (
    <button
      type="button"
      data-planner-sound
      aria-pressed={on}
      aria-label={blocked ? t(lang, 'soundBlocked') : t(lang, 'soundName')}
      title={t(lang, SOUND_TITLE[state])}
      onClick={() => onToggle(!on)}
      className={`plnr-sound ${blocked ? 'plnr-sound-blocked' : on ? 'plnr-accent-soft' : 'plnr-quiet'}`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4z" />
        {on && <path d="M15.5 8.5a5 5 0 0 1 0 7M18.4 5.6a9 9 0 0 1 0 12.8" />}
        {state === 'off' && <path d="m16 9.5 5 5m0-5-5 5" />}
      </svg>
      {blocked && <span>{t(lang, 'soundBlocked')}</span>}
    </button>
  )
}

// Действие под защитой самообновления, см. PlannerDashboard.
type RunAction = <R>(action: (signal: AbortSignal) => Promise<R>) => Promise<R>

// Фон только что вставил или убрал карточку: под пальцем могли оказаться кнопки чужой заявки, а человек целился
// ещё в прежнюю. Столько после этого кнопки карточек нажатие не принимают.
const CARDS_MOVED_GUARD_MS = 500
const cardsJustMoved = (movedAt: number) => Date.now() - movedAt < CARDS_MOVED_GUARD_MS

// Тело ответа с ошибкой; связь оборвалась или пришёл не JSON: пусто, форма покажет свою строку.
async function readJson(res: Response | null) {
  return (await res?.json().catch(() => null)) ?? {}
}

function ModalShell({ title, lang, onClose, children }: { title: string; lang: Lang; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div className="plnr-card rounded-xl p-5 w-full max-w-sm space-y-3 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-medium">{title}</h3>
          {/* 44x44 tap target per DESIGN.md's icon-action-button rule --
              founder reported the visible ✕ (previously just text-sm px-1)
              as not closing the modal; a glyph that small is easy to miss
              entirely, especially on the tablet this page is meant for. */}
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'close')}
            className="plnr-close-btn shrink-0 -mr-2 -mt-2 w-11 h-11 flex items-center justify-center rounded-full text-lg"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

// 16 px на телефоне: iOS Safari приближает страницу при фокусе на поле мельче 16 px (замечание 1).
const inputClass = 'plnr-input w-full min-w-0 min-h-11 border rounded-lg px-3 py-2 text-base sm:text-sm'
const fieldLabelClass = 'block text-xs font-medium plnr-text-2 mb-1'

// Дата и время с подписями и уже заполнены: на iPhone пустое поле даты рисуется пустой
// плашкой без подсказки, и основатель не видел, куда нажать (замечание 4).
function DateTimeFields({ lang, date, time, onDate, onTime, idPrefix, timeBusy = false, busyLine = null }: {
  lang: Lang
  date: string
  time: string
  onDate: (v: string) => void
  onTime: (v: string) => void
  idPrefix: string
  // Выбранное время пересекается с записью мастера: поле подсвечено, под ним «Это время занято».
  timeBusy?: boolean
  // «Лариса: занято 15:00–16:30, 18:00–19:00» под полями, когда выбраны мастер и дата.
  busyLine?: string | null
}) {
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-date`} className={fieldLabelClass}>{t(lang, 'dateLabel')}</label>
          <input id={`${idPrefix}-date`} type="date" value={date} onChange={e => onDate(e.target.value)} className={`${inputClass} plnr-datetime`} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-time`} className={fieldLabelClass}>{t(lang, 'timeLabel')}</label>
          <input
            id={`${idPrefix}-time`}
            type="time"
            value={time}
            onChange={e => onTime(e.target.value)}
            aria-invalid={timeBusy || undefined}
            aria-describedby={timeBusy ? `${idPrefix}-time-busy` : undefined}
            className={`${inputClass} plnr-datetime ${timeBusy ? 'ring-2 ring-red-500' : ''}`}
          />
          {timeBusy && <p id={`${idPrefix}-time-busy`} className={`${busyTextClass} mt-1`} style={busyTextStyle}>{t(lang, 'timeBusy')}</p>}
        </div>
      </div>
      {busyLine && <p className={busyTextClass} style={busyTextStyle}>{busyLine}</p>}
    </div>
  )
}

// Красный текст занятости, читаемый в обеих темах планировщика: light-dark() следует color-scheme
// .planner-shell (светлая, тёмная, авто). Браузер без light-dark() берёт text-red-500 из класса.
const busyTextClass = 'text-xs font-medium text-red-500'
const busyTextStyle = { color: 'light-dark(var(--color-red-700), var(--color-red-400))' }

// Ответ 409 master_busy от сервера (запись, перенос, подтверждение черновика) строкой на языке планировщика.
function busyErrorText(data: { code?: string; conflict?: Partial<MasterConflict> } | null, lang: Lang): string | null {
  const c = data?.code === 'master_busy' ? data.conflict : null
  if (!c?.masterName || !c.startsAt || !c.endsAt) return null
  return masterBusyMessage({ bookingId: '', masterName: c.masterName, clientName: c.clientName ?? null, startsAt: c.startsAt, endsAt: c.endsAt }, lang)
}

// Занятость мастера в форме записи и переноса, до нажатия кнопки (просьба основателя 28.12): строка
// с занятыми интервалами дня и пересечение выбранного времени с учётом длительности услуги.
function masterBusyState(args: {
  bookings: Booking[]
  serviceMinutes: ServiceMinutes
  masterName: string | null
  date: string
  time: string
  minutes: number
  excludeId?: string
  lang: Lang
}): { busyLine: string | null; clash: MasterConflict | null } {
  const { bookings, serviceMinutes, masterName, date, time, minutes, excludeId, lang } = args
  if (!masterName || !date) return { busyLine: null, clash: null }
  const intervals = masterBusyIntervals(bookings, masterName, date, serviceMinutes, excludeId)
  const startsAt = resolveKzDateTime(date, time)
  const clash = startsAt ? findMasterConflict(bookings, { masterName, startsAt, minutes, excludeId }, serviceMinutes) : null
  return { busyLine: intervals.length ? masterBusyLine(masterName, intervals, lang) : null, clash }
}

function AddBookingModal({ lang, roster, bookings, serviceMinutes, initialDate, runAction, onClose, onCreated, onSaved }: {
  lang: Lang
  roster: SalonRoster
  bookings: Booking[]
  serviceMinutes: ServiceMinutes
  initialDate: string
  runAction: RunAction
  onClose: () => void
  // Запись создана (или могла быть создана: ответ потерялся), звук о ней не нужен.
  onCreated: (booking: { id?: string; service_name: string; starts_at: string }) => void
  onSaved: () => void
}) {
  // Услуга и мастер из списка салона (замечания 2 и 3). Салон без списка услуг (старые салоны
  // админа) по-прежнему вписывает услугу текстом.
  const hasServiceList = roster.services.length > 0
  // Только услуги, у которых есть мастер; скрытые называем под списком (решение основателя 28.12).
  const { services: serviceOptions, hidden: hiddenServices } = bookableServices(roster)
  // Мастер обязателен, если у салона есть мастера: пункта «Без мастера» больше нет.
  const masterRequired = roster.masters.length > 0
  const [serviceName, setServiceName] = useState('')
  // Салон без списка услуг и с одним мастером: мастер сразу выбран.
  const [masterName, setMasterName] = useState(() => (!hasServiceList && roster.masters.length === 1 ? roster.masters[0] : ''))
  const [date, setDate] = useState(initialDate)
  const [time, setTime] = useState(() => defaultBookingTime(initialDate, Date.now()))
  const [clientName, setClientName] = useState('')
  const [clientPhone, setClientPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const masterOptions = hasServiceList ? mastersForService(roster, serviceName) : roster.masters
  const noMasterForService = hasServiceList && !!serviceName && roster.masters.length > 0 && masterOptions.length === 0

  function chooseService(v: string) {
    setServiceName(v)
    setError(null)
    // Один мастер на услугу: выбираем его сразу; прежний выбор, который эту услугу не делает, сбрасываем.
    setMasterName(prev => masterAfterServiceChange(roster, v, prev))
  }

  const missingMaster = masterRequired && !masterName
  const noBookableServices = hasServiceList && serviceOptions.length === 0
  // Длительность новой записи: «Минут» услуги из мастера салона, иначе 60.
  const { busyLine, clash } = masterBusyState({
    bookings, serviceMinutes, masterName: masterName || null, date, time, lang,
    minutes: minutesForService(serviceName, serviceMinutes) ?? DEFAULT_BOOKING_MINUTES,
  })

  async function save() {
    setError(null)
    if (missingMaster) { setError(t(lang, 'masterRequired')); return }
    if (clash) { setError(masterBusyMessage(clash, lang)); return }
    const phone = manualBookingPhone(clientPhone)
    if ('error' in phone) { setError(t(lang, 'phoneIncomplete')); return }
    setSaving(true)
    await runAction(async signal => {
      const res = await fetch('/api/planner/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceName, masterName, date, time, clientName, clientPhone: phone.phone ?? '' }),
        signal,
      }).catch(() => null)
      const data = await readJson(res)
      const startsAt = resolveKzDateTime(date, time)
      if ((!res || res.ok) && startsAt) onCreated({ id: data.id, service_name: serviceName.trim(), starts_at: startsAt })
      setSaving(false)
      if (!res?.ok) {
        const localized = data.code === 'master_required' ? t(lang, 'masterRequired')
          : data.code === 'service_without_masters' ? t(lang, 'noMasterForService')
          : busyErrorText(data, lang)
        setError(localized || data.error || t(lang, 'saveFailed'))
        return
      }
      onSaved()
    })
  }

  return (
    <ModalShell title={t(lang, 'addBookingTitle')} lang={lang} onClose={onClose}>
      <div className="space-y-3">
        <div>
          <label htmlFor="add-service" className={fieldLabelClass}>{t(lang, 'serviceLabel')}</label>
          {noBookableServices ? (
            <p className="text-sm plnr-text-2">{t(lang, 'noServicesWithMasters')}</p>
          ) : hasServiceList ? (
            <select id="add-service" value={serviceName} onChange={e => chooseService(e.target.value)} className={inputClass}>
              <option value="" disabled>{t(lang, 'chooseService')}</option>
              {serviceOptions.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          ) : (
            <input id="add-service" value={serviceName} onChange={e => setServiceName(e.target.value)} className={inputClass} />
          )}
          {!noBookableServices && hiddenServices.length > 0 && (
            <p className="text-xs plnr-text-3 mt-1">{t(lang, 'hiddenServices').replace('{list}', hiddenServices.join(', '))}</p>
          )}
        </div>
        {masterRequired && !noBookableServices && (
          <div>
            <label htmlFor="add-master" className={fieldLabelClass}>{t(lang, 'masterLabel')}</label>
            <select
              id="add-master"
              value={masterName}
              onChange={e => { setMasterName(e.target.value); setError(null) }}
              disabled={hasServiceList && !serviceName}
              className={`${inputClass} disabled:opacity-50`}
            >
              <option value="" disabled>{t(lang, 'chooseMaster')}</option>
              {masterOptions.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            {noMasterForService && <p className="text-xs plnr-text-3 mt-1">{t(lang, 'noMasterForService')}</p>}
          </div>
        )}
        <DateTimeFields
          lang={lang}
          date={date}
          time={time}
          onDate={v => { setDate(v); setError(null) }}
          onTime={v => { setTime(v); setError(null) }}
          idPrefix="add"
          timeBusy={!!clash}
          busyLine={busyLine}
        />
        <div>
          <label htmlFor="add-client" className={fieldLabelClass}>{t(lang, 'clientName')}</label>
          <input id="add-client" value={clientName} onChange={e => setClientName(e.target.value)} autoComplete="off" className={inputClass} />
        </div>
        <div>
          <label htmlFor="add-phone" className={fieldLabelClass}>{t(lang, 'clientPhone')}</label>
          <input
            id="add-phone"
            value={clientPhone}
            onChange={e => setClientPhone(plannerPhoneInput(e.target.value))}
            placeholder="+7 777 123 45 67"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            spellCheck={false}
            className={`${inputClass} tabular-nums`}
          />
        </div>
        {error && <div role="alert" className="text-sm text-red-400" style={busyTextStyle}>{error}</div>}
        {!error && missingMaster && !!serviceName.trim() && masterOptions.length > 0 && (
          <p className="text-xs plnr-text-3">{t(lang, 'masterRequired')}</p>
        )}
        <button
          disabled={saving || !serviceName.trim() || !date || !time || missingMaster || !!clash}
          onClick={save}
          className="w-full min-h-11 plnr-accent disabled:opacity-50 rounded-lg px-3 py-2 text-sm font-medium"
        >
          {saving ? t(lang, 'saving') : t(lang, 'add')}
        </button>
      </div>
    </ModalShell>
  )
}

// Parameterized with the real booking's own service/time so a tap is
// actually ready to send, not a generic fill-in-the-blanks stub -- founder
// asked for "стандартные скрипты для ответа" while testing this modal.
// A fixed built-in set on purpose (no per-salon custom-template CRUD --
// that's a bigger, separate feature nobody asked for yet). Message BODIES
// are translated too (unlike the rest of this file's ru-only data) since
// the whole point is being ready to send as-is -- kept to simple,
// non-inflected "label, value" phrasing so an arbitrary Cyrillic service
// name typed by the salon owner never has to be grammatically declined
// inside a Kazakh sentence.
function buildQuickReplies(b: Booking, lang: Lang): { label: string; text: string }[] {
  const when = fmtDateTime(b.starts_at, lang)
  const service = b.master_name ? `${b.service_name} (${b.master_name})` : b.service_name
  if (lang === 'kk') {
    return [
      { label: t(lang, 'qrReplyConfirm'), text: `Сәлеметсіз бе! Жазылуыңызды растаймыз: ${service}, ${when}. Сізді күтеміз!` },
      { label: t(lang, 'qrReplyRemind'), text: `Жазылуыңызды еске саламыз: ${service}, ${when}. Жоспарыңыз өзгерсе, бізге хабарласыңыз.` },
      { label: t(lang, 'qrReplyReschedule'), text: `Сәлеметсіз бе! Өкінішке орай, жазылуыңызды ауыстыру керек (${service}, ${when}). Сізге қай уақыт ыңғайлы болады?` },
      { label: t(lang, 'qrReplyLate'), text: `Сәлеметсіз бе! Сізді «${service}» қызметіне ${when} күтеміз — кешігетін болсаңыз, хабарласыңызшы.` },
    ]
  }
  return [
    { label: t(lang, 'qrReplyConfirm'), text: `Здравствуйте! Подтверждаем вашу запись: ${service}, ${when}. Ждём вас!` },
    { label: t(lang, 'qrReplyRemind'), text: `Напоминаем о записи: ${service}, ${when}. Если планы изменились, напишите нам, пожалуйста.` },
    { label: t(lang, 'qrReplyReschedule'), text: `Здравствуйте! К сожалению, нужно перенести вашу запись (${service}, ${when}). Когда вам будет удобно?` },
    { label: t(lang, 'qrReplyLate'), text: `Здравствуйте! Ждём вас на «${service}» ${when} — если задерживаетесь, дайте, пожалуйста, знать.` },
  ]
}

type ConversationMessage = { id: string; direction: string; text: string; isAiGenerated: boolean; createdAt: string }

function MessageModal({ booking, lang, onClose, onSent }: { booking: Booking; lang: Lang; onClose: () => void; onSent: () => void }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<ConversationMessage[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const threadRef = useRef<HTMLDivElement>(null)

  // Founder's own ask right after this modal shipped: replying blind, with
  // no view of what was already said, isn't enough -- show the real thread
  // first. Best-effort: a failed fetch just leaves the thread empty, it
  // never blocks composing/sending a new message.
  useEffect(() => {
    let cancelled = false
    fetch(`/api/planner/bookings/${booking.id}/message`)
      .then(res => (res.ok ? res.json() : { messages: [] }))
      .then(data => { if (!cancelled) setHistory(data.messages || []) })
      .catch(() => {})
      .finally(() => { if (!cancelled) setHistoryLoading(false) })
    return () => { cancelled = true }
  }, [booking.id])

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight })
  }, [history])

  async function send() {
    setSending(true)
    setError(null)
    const res = await fetch(`/api/planner/bookings/${booking.id}/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    const data = await res.json().catch(() => ({}))
    setSending(false)
    if (!res.ok) { setError(data.error || t(lang, 'sendFailed')); return }
    onSent()
  }

  return (
    <ModalShell title={t(lang, 'messageClientTitle')} lang={lang} onClose={onClose}>
      <div className="space-y-2">
        <div ref={threadRef} className="max-h-56 overflow-y-auto plnr-card-2 rounded-lg p-2 space-y-1.5">
          {historyLoading ? (
            <div className="text-xs plnr-text-3 p-1">{t(lang, 'loadingThread')}</div>
          ) : history.length === 0 ? (
            <div className="text-xs plnr-text-3 p-1">{t(lang, 'noThread')}</div>
          ) : (
            history.map(m => (
              <div key={m.id} className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] rounded-lg px-2.5 py-1.5 text-xs ${m.direction === 'outbound' ? 'plnr-accent' : 'plnr-quiet'}`}>
                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                  <div className="text-[10px] opacity-70 mt-0.5">{fmtDateTime(m.createdAt, lang)}</div>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {buildQuickReplies(booking, lang).map(r => (
            <button
              key={r.label}
              type="button"
              onClick={() => setText(r.text)}
              className="text-xs plnr-quiet rounded-full px-2.5 py-1.5"
            >
              {r.label}
            </button>
          ))}
        </div>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={4} placeholder={t(lang, 'messageText')} className={inputClass} />
        {error && <div className="text-sm text-red-400">{error}</div>}
        <button
          disabled={sending || !text.trim()}
          onClick={send}
          className="w-full plnr-accent disabled:opacity-50 rounded-lg px-3 py-2 text-sm font-medium"
        >
          {sending ? t(lang, 'sending') : t(lang, 'send')}
        </button>
      </div>
    </ModalShell>
  )
}

function RescheduleModal({ booking, bookings, serviceMinutes, lang, runAction, onClose, onSaved }: {
  booking: Booking
  bookings: Booking[]
  serviceMinutes: ServiceMinutes
  lang: Lang
  runAction: RunAction
  onClose: () => void
  onSaved: () => void
}) {
  const bookingId = booking.id
  // Поля сразу показывают текущие дату и время записи (по Алматы), а не пустые плашки.
  const [date, setDate] = useState(() => dayKey(booking.starts_at))
  const [time, setTime] = useState(() => new Date(new Date(booking.starts_at).getTime() + 5 * 60 * 60 * 1000).toISOString().slice(11, 16))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Сама переносимая запись себе не мешает; отменённую сервер двигает без проверки.
  const { busyLine, clash } = masterBusyState({
    bookings, serviceMinutes, date, time, lang, excludeId: bookingId,
    masterName: booking.status === 'cancelled' ? null : booking.master_name,
    minutes: bookingMinutes(booking, serviceMinutes),
  })

  async function save() {
    if (clash) { setError(masterBusyMessage(clash, lang)); return }
    setSaving(true)
    setError(null)
    await runAction(async signal => {
      const res = await fetch(`/api/planner/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, time }),
        signal,
      }).catch(() => null)
      const data = await readJson(res)
      setSaving(false)
      if (!res?.ok) { setError(busyErrorText(data, lang) || data.error || t(lang, 'rescheduleFailed')); return }
      onSaved()
    })
  }

  return (
    <ModalShell title={t(lang, 'rescheduleTitle')} lang={lang} onClose={onClose}>
      <div className="space-y-3">
        <DateTimeFields
          lang={lang}
          date={date}
          time={time}
          onDate={v => { setDate(v); setError(null) }}
          onTime={v => { setTime(v); setError(null) }}
          idPrefix="move"
          timeBusy={!!clash}
          busyLine={busyLine}
        />
        {error && <div role="alert" className="text-sm text-red-400" style={busyTextStyle}>{error}</div>}
        <button
          disabled={saving || !date || !time || !!clash}
          onClick={save}
          className="w-full min-h-11 plnr-accent disabled:opacity-50 rounded-lg px-3 py-2 text-sm font-medium"
        >
          {saving ? t(lang, 'saving') : t(lang, 'reschedule')}
        </button>
      </div>
    </ModalShell>
  )
}

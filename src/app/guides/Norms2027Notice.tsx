import Link from 'next/link'
import { calculateIpTaxes } from '@/lib/ipTaxes'
import { ipVosmsMonthly, normsFor, opvrPercent } from '@/lib/kzNorms'

// Плашка на гайдах «2026» (задача № 34, решение 28.12.2026): до выпуска гайдов
// на 2027 год (январь, marketer) страницы остаются про 2026 год, а плашка
// говорит, какие нормы действуют с 1 января 2027 года и что калькулятор уже
// считает по ним. Числа берутся из kzNorms.ts, в текст не вписаны.
//
// Казахский текст плашки вычитан основателем 28.12.2026 и стоит дословно (тире
// «–» в перечне норм его выбор), поэтому строка «текст проверяется» выключена
// (KK_UNREVIEWED = false). При новой правке kk вернуть true до его вычитки.
//
// Серверный компонент без дат и состояния: показывается всегда, в светлой и
// тёмной теме читается за счёт токенов --nav-*.

const KK_UNREVIEWED = false
const KK_REVIEW_LINE = 'Бұл мәтін қазір тексеріліп жатыр, қателіктер болуы мүмкін.'

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
const tenge = (n: number) => `${num(n)}\u00a0₸`

export default function Norms2027Notice({ lang, variant = 'general' }: { lang: 'ru' | 'kk'; variant?: 'general' | 'forma910' }) {
  const n = normsFor(2027)
  const minimum = calculateIpTaxes({ monthlyIncome: 0, contributionBase: n.mzp, bornBefore1975: false, taxRatePercent: 4, year: 2027 })
  const MRP = tenge(n.mrp)
  const MZP = tenge(n.mzp)
  const OPVR = `${String(opvrPercent(2027)).replace('.', ',')}%`
  const VOSMS = tenge(ipVosmsMonthly(2027))
  const MIN = tenge(minimum.contributionsMonthly)

  const ru = {
    title: 'С 1 января 2027 года нормы другие',
    f910: 'Декларация 910 за второе полугодие 2026 года (сдать до 15 февраля 2027) заполняется по нормам 2026 года, цифры ниже для неё. ',
    body: `Цифры на этой странице для 2026 года. С 1 января 2027 года МРП ${MRP}, МЗП ${MZP}, ОПВР ${OPVR}, ВОСМС ИП за себя ${VOSMS} в месяц, минимум взносов ИП за себя ${MIN} в месяц.`,
    linkHead: '',
    link: 'Калькулятор налогов ИП',
    linkTail: ' уже считает по нормам 2027 года с 1 января.',
    href: '/tools/nalogi',
  }
  const kk = {
    title: '2027 жылғы 1 қаңтардан бастап нормалар өзгереді.',
    f910: '2026 жылғы екінші жартыжылдыққа арналған 910.00 нысаны бойынша декларация (2027 жылғы 15 ақпанға дейін тапсырылады) 2026 жылғы нормаларға сәйкес толтырылады. Төмендегі сандар осы декларацияны толтыруға арналған. ',
    body: `Бұл беттегі сандар 2026 жылға арналған. 2027 жылғы 1 қаңтардан бастап АЕК – ${MRP}, ЕТЖ – ${MZP}, ЖМЗЖ – ${OPVR}, ЖК-нің өзі үшін МӘМС жарнасы айына ${VOSMS}, ал ЖК-нің өзі үшін төленетін жарналардың ең төменгі сомасы айына ${MIN} болады.`,
    linkHead: '1 қаңтардан бастап ',
    link: 'ЖК салығының калькуляторы',
    linkTail: ' 2027 жылғы нормалар бойынша есептейді.',
    href: '/tools/kk/nalogi',
  }
  const t = lang === 'kk' ? kk : ru

  return (
    <div
      role="note"
      data-norms-2027-notice
      className="rounded-xl p-4"
      style={{ background: 'var(--nav-surface-glass)', border: '1px solid var(--nav-accent)' }}
    >
      <p className="font-semibold m-0" style={{ color: 'var(--nav-text-primary)' }}>{t.title}</p>
      <p className="text-sm" style={{ marginTop: '0.375rem', color: 'var(--nav-text-secondary)' }}>
        {variant === 'forma910' ? t.f910 : ''}
        {t.body}{' '}
        {t.linkHead}
        <Link
          href={t.href}
          hrefLang={lang}
          style={{ color: 'var(--nav-text-primary)', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: '3px' }}
        >
          {t.link}
        </Link>
        {t.linkTail}
      </p>
      {lang === 'kk' && KK_UNREVIEWED && (
        <p className="text-xs" style={{ marginTop: '0.375rem', color: 'var(--nav-text-muted)' }}>{KK_REVIEW_LINE}</p>
      )}
    </div>
  )
}

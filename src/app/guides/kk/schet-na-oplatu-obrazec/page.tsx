import type { Metadata } from 'next'
import Link from 'next/link'
import GuideShell from '../../GuideShell'
import { getGuide, guideAlternates, guideMetaTitle } from '@/lib/guides'
import {
  COMMON_KNP,
  ECONOMY_SECTORS,
  NBK_CODES_RULES,
  SCHET_CHECKED,
  SCHET_EXAMPLE_BIK,
  SCHET_EXAMPLE_BUYER,
  SCHET_EXAMPLE_DATE,
  SCHET_EXAMPLE_IIK,
  SCHET_EXAMPLE_NUMBER,
  SCHET_EXAMPLE_SELLER,
  SCHET_GUIDE,
  SCHET_VAT_RATE,
  schetExample,
} from '@/lib/schetObrazec'
import { formatMoney } from '@/lib/nakladnayaZ2'
import { formatTenge } from '@/lib/mrp'
import { formatKkDate } from '@/lib/seoLaunch'

// kk вычитан основателем 29.12.2026 (плашки «мәтін тексеріліп жатыр» нет, запись снята в kkReview.ts).
// Термины: ОЖА, консультациялық, жиынтық сома, бастапқы есепке алу құжаты (как в приказе № 562), ТМК в интерфейсе.
const guide = getGuide('schet-na-oplatu-obrazec') ?? SCHET_GUIDE

export const metadata: Metadata = {
  title: guideMetaTitle(guide.kk.title),
  description: guide.kk.description,
  keywords:
    'төлем шоты үлгісі, төлем шоты қазақша, КБе деген не, төлем мақсатының коды, ТМК тауарлар үшін, ТМК қызметтер үшін, ҚҚС-пен төлем шоты 2026',
  alternates: {
    canonical: `https://invoices.kz/guides/kk/${guide.slug}`,
    languages: guideAlternates(guide.slug),
  },
  openGraph: {
    type: 'article',
    locale: 'kk_KZ',
    url: `https://invoices.kz/guides/kk/${guide.slug}`,
    siteName: 'INVOICES.KZ',
    title: guide.kk.title,
    description: guide.kk.description,
    images: [{ url: 'https://invoices.kz/og-image.png', width: 1200, height: 630, alt: guide.kk.title }],
  },
}

export default function Page() {
  const ex = schetExample()
  // «2026 жылғы 30 қараша» + «-дағы»: «қарашадағы жағдай бойынша». Ай жіңішке болса (сәуір, шілде), жалғау «-дегі» болады.
  const checkedAsOf = `${formatKkDate(SCHET_CHECKED)}дағы`
  // Пример: «30.11.2026» -> «2026 жылғы 30 қараша» + «-дағы» (қараша қалың, жалғау «-дағы»).
  const exampleDate = `${formatKkDate(SCHET_EXAMPLE_DATE.split('.').reverse().join('-'))}дағы`
  const sectorsShown = ECONOMY_SECTORS.filter(s => [6, 7, 8, 9].includes(s.code))
  return (
    <GuideShell guide={guide} lang="kk">
      <p className="lead">
        Төменде төлем шотының әр бөлігінде қандай мәліметтер көрсетілетіні және КБе мен ТМК кодтарын қайдан алуға
        болатыны түсіндіріледі. Кодтар {checkedAsOf} жағдай бойынша Ұлттық Банктің № {NBK_CODES_RULES.number}{' '}
        Қағидаларына сәйкес тексерілді. Шотты тегін <Link href="/tools/kk/schet">төлем шоты генераторында</Link>{' '}
        жасауға болады, ал шоттың төленбей қалуына әкелетін жиі қателер «
        <Link href="/guides/kk/kak-vystavit-schet-ip">Төлем шотын қалай жазу керек</Link>» мақаласында түсіндіріледі.
      </p>

      <h2>Бұл қандай құжат</h2>
      <ul>
        <li>
          <strong>Бекітілген нысаны жоқ.</strong> ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы № 562 бұйрығында
          көрсетілген бастапқы есепке алу құжаттарының 51 нысанының арасында төлем шоты жоқ. Сондықтан ол еркін
          нысанда жасалады.
        </li>
        <li>
          <strong>Шоттың мақсаты.</strong> Сатып алушыға төлем тапсырмасын қосымша түсіндірусіз толтыруға қажетті барлық
          мәліметті беру: кімге, қай шотқа, қандай кодтарды көрсетіп және қанша төлеу керек.
        </li>
        <li>
          <strong>Сатуды қандай құжаттар растайды?</strong> Шот емес, бастапқы құжаттар: қызметтер көрсетілген жағдайда{' '}
          <Link href="/guides/kk/akt-vypolnennyh-rabot-obrazec">орындалған жұмыстар актісі (ОЖА)</Link>, тауарлар
          берілген жағдайда{' '}
          <Link href="/guides/kk/nakladnaya-na-otpusk-zapasov-obrazec">Қ-2 нысанындағы жүкқұжат</Link>.
        </li>
      </ul>

      <h2>Төлем тапсырмасына арналған блок</h2>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Жол</th>
              <th>Не жазылады</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Бенефициар</td>
              <td>Ақша алушы. Банктегі деректерге сәйкес ЖШС немесе ЖК атауы және оның БСН-і (ЖК үшін ЖСН) көрсетіледі.</td>
            </tr>
            <tr>
              <td>ЖСК</td>
              <td>IBAN форматындағы банктік шотыңыздың нөмірі. Ол 20 таңбадан тұрады және KZ әріптерінен басталады.</td>
            </tr>
            <tr>
              <td>Бенефициардың банкі</td>
              <td>Шот ашылған банктің атауы.</td>
            </tr>
            <tr>
              <td>БСК</td>
              <td>
                Банктің сәйкестендіру коды. Мысалы, Kaspi Bank үшін CASPKZKA. Кодты{' '}
                <Link href="/bik/kk">банктердің БСК анықтамалығынан</Link> тексеруге болады.
              </td>
            </tr>
            <tr>
              <td>КБе</td>
              <td>Екі таңбалы бенефициар коды. Оның бірінші цифры алушының резиденттігін, екіншісі экономика секторын көрсетеді.</td>
            </tr>
            <tr>
              <td>Төлем мақсатының коды (ТМК)</td>
              <td>Ұлттық Банктің кестесіне сәйкес төлемнің мақсатын білдіретін үш таңбалы код.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>КБе: бенефициардың қандай кодын көрсету керек</h2>
      <ul>
        <li>
          <strong>Неден тұрады.</strong> Ұлттық Банктің № {NBK_CODES_RULES.number} Қағидаларының 5-тармағына сәйкес,
          төлем кодындағы III–IV таңбалар бенефициар кодын (КБе) құрайды. Оның бірінші цифры бенефициардың
          резиденттігін, екінші цифры экономика секторын көрсетеді. Резиденттік белгісі 6-тармаққа сәйкес
          анықталады: «1» резидент, «2» бейрезидент.
        </li>
        <li>
          <strong>ЖШС.</strong> Мемлекеттік емес қаржылық емес ұйымдарға жататын Қазақстан резиденті ЖШС үшін КБе: 17.
        </li>
        <li>
          <strong>ЖК.</strong> Қазақстан резиденті ЖК үшін КБе: 19 (9-сектор, үй шаруашылықтары). ЖК-нің экономика
          секторын анықтағанда экономика секторларының қолданыстағы жіктеуішін ескеру қажет. Өз шотыңыз үшін нақты
          кодты банктен немесе банк берген деректемелерден тексеріңіз.
        </li>
      </ul>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Сектор коды</th>
              <th>Қағидаларға 1-қосымша бойынша сектор</th>
            </tr>
          </thead>
          <tbody>
            {sectorsShown.map(s => (
              <tr key={s.code}>
                <td className="tabular-nums">{s.code}</td>
                <td>{s.kk}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>ТМК: төлем мақсатының қандай кодын көрсету керек</h2>
      <p>Төлем мақсатының коды (ТМК) Қағидаларда «төлем белгілеу коды» деп аталады.</p>
      <p>
        Кодтар Қағидаларға 2-қосымшадан алынған (2022 жылғы 27 тамыздағы № {NBK_CODES_RULES.appendix2RevisedBy.number}{' '}
        қаулының редакциясы, соңғы өзгерістер 2026 жылғы 3 шілдедегі № {NBK_CODES_RULES.appendix2LastChange.number}{' '}
        қаулымен енгізілген). Шотта код сатып алушыға кеңес ретінде беріледі, ал төлем тапсырмасында оны түпкілікті
        төлеуші қояды.
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>ТМК</th>
              <th>Не үшін</th>
            </tr>
          </thead>
          <tbody>
            {COMMON_KNP.map(k => (
              <tr key={k.code}>
                <td className="tabular-nums">{k.code}</td>
                <td>{k.kk}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Сандармен толтыру мысалы</h2>
      <p className="note">
        Бұл ойдан алынған деректер негізінде жасалған мысал. Жеткізуші: ЖК «Пример» (ЖСН {SCHET_EXAMPLE_SELLER.bin}),
        сатып алушы: «Образец» ЖШС (БСН {SCHET_EXAMPLE_BUYER.bin}). {exampleDate} № {SCHET_EXAMPLE_NUMBER} шот. Төлем
        деректемелері: ЖСК {SCHET_EXAMPLE_IIK}, БСК {SCHET_EXAMPLE_BIK}, КБе 19, ТМК 710 (тауарлар).
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>№</th>
              <th>Атауы</th>
              <th>Саны</th>
              <th>Бірлік</th>
              <th>Бағасы</th>
              <th>Сомасы</th>
            </tr>
          </thead>
          <tbody>
            {ex.lines.map(l => (
              <tr key={l.n}>
                <td className="tabular-nums">{l.n}</td>
                <td>{l.nameKk}</td>
                <td className="tabular-nums">{l.qty}</td>
                <td>{l.unitKk}</td>
                <td className="tabular-nums">{formatMoney(l.price)}</td>
                <td className="tabular-nums">{formatMoney(l.amount)}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={5}>Жиыны</td>
              <td className="tabular-nums">
                <strong>{formatMoney(ex.total)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Егер жеткізуші ҚҚС төлеушісі болса және бағалар ҚҚС-ты ескере отырып көрсетілсе, жалпы соманың астында «оның
        ішінде ҚҚС {SCHET_VAT_RATE}%» деген жол беріледі. ҚҚС сомасы: {formatTenge(ex.total)} × {SCHET_VAT_RATE} /{' '}
        {100 + SCHET_VAT_RATE} = <strong>{formatTenge(ex.vatTotal)}</strong>. ҚҚС-сыз сома: {formatTenge(ex.netTotal)}.
      </p>

      <h2>Тегін құрал не істейді</h2>
      <ul>
        <li>
          <strong>Не істейді.</strong> <Link href="/tools/kk/schet">Төлем шоты генераторы</Link> төлем тапсырмасына
          қажетті деректемелерді қалыптастырады, БСК-ны банктер анықтамалығынан қояды, бенефициардың түріне қарай КБе
          ұсынады (өрісті түзетуге болады), жалпы соманы және {SCHET_VAT_RATE}% ҚҚС-ты есептейді, соманы сөзбен жазады.
          Дайын құжатты PDF форматында алуға болады. Бланк орыс тілінде.
        </li>
      </ul>

      <p className="note">
        Дереккөздер {checkedAsOf} жағдай бойынша тексерілді: «
        <a href="https://adilet.zan.kz/kaz/docs/V1600014365" rel="noopener noreferrer">
          Экономика секторларының және төлемдер белгілеу кодтарын қолдану қағидалары
        </a>
        » (ҚР Ұлттық Банкі Басқармасының 2016 жылғы 31 тамыздағы № {NBK_CODES_RULES.number} қаулысы), 5 және
        6-тармақтар, 1 және 2-қосымшалар; ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы{' '}
        <a href="https://adilet.zan.kz/kaz/docs/V1200008265" rel="noopener noreferrer">
          № 562 бұйрығы
        </a>
        . Бұл материал ақпараттық сипатта және салықтық немесе бухгалтерлік кеңес болып табылмайды.
      </p>
    </GuideShell>
  )
}

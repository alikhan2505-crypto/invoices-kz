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

// kk: вычитка носителем ждёт основателя (плашка «мәтін тексеріліп жатыр» из kkReview.ts).
// Термины по вычитке 29.11.2026: ОЖА, консультациялық, жиынтық сома, үздіксіз нөмірлеу.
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
  // «2026 жылғы 30 қараша» + «-да»: «қарашада». Ай жіңішке болса (сәуір, шілде), жалғау «-де» болады.
  const checkedAt = `${formatKkDate(SCHET_CHECKED)}да`
  const sectorsShown = ECONOMY_SECTORS.filter(s => [6, 7, 8, 9].includes(s.code))
  return (
    <GuideShell guide={guide} lang="kk">
      <p className="lead">
        Төменде төлем шотына блоктар бойынша не жазылатыны және КБе мен ТМК кодтарын қайдан алу керегі көрсетілген. Кодтар{' '}
        {checkedAt} Ұлттық Банктің № {NBK_CODES_RULES.number} Қағидалары бойынша тексерілді. Шотты тегін{' '}
        <Link href="/tools/kk/schet">төлем шоты генераторында</Link> толтыруға болады, ал шотты төлемеуге әкелетін жиі
        қателер <Link href="/guides/kk/kak-vystavit-schet-ip">төлем шотын қалай жазу</Link> мақаласында түсіндірілген.
      </p>

      <h2>Бұл қандай құжат</h2>
      <ul>
        <li>
          <strong>Нысаны жоқ.</strong> ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы № 562 бұйрығындағы бастапқы
          есептік құжаттардың 51 нысанының арасында төлем шоты жоқ. Оны еркін нысанда жасайды.
        </li>
        <li>
          <strong>Шоттың міндеті.</strong> Сатып алушыға төлем тапсырмасын қоңыраусыз толтыруға қажеттінің бәрін беру:
          кімге, қай шотқа, қандай кодтармен және қанша төлеу керек.
        </li>
        <li>
          <strong>Сатуды не растайды.</strong> Шот емес, бастапқы құжаттар: қызметтер үшін{' '}
          <Link href="/guides/kk/akt-vypolnennyh-rabot-obrazec">орындалған жұмыстар актісі (ОЖА)</Link>, тауарлар үшін{' '}
          <Link href="/guides/kk/nakladnaya-na-otpusk-zapasov-obrazec">З-2 жүкқұжаты</Link>.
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
              <td>Ақша алушы: банктегідей ЖШС немесе ЖК атауы және оның БСН-і (ЖК-де ЖСН).</td>
            </tr>
            <tr>
              <td>ЖСК</td>
              <td>IBAN форматындағы банк шотыңыздың нөмірі: 20 таңбадан тұрады, KZ әріптерінен басталады.</td>
            </tr>
            <tr>
              <td>Бенефициардың банкі</td>
              <td>Шот ашылған банктің атауы.</td>
            </tr>
            <tr>
              <td>БСК</td>
              <td>
                Банк коды, мысалы Kaspi Bank үшін CASPKZKA. <Link href="/bik/kk">Банктердің БСК анықтамалығында</Link>{' '}
                тексеруге болады.
              </td>
            </tr>
            <tr>
              <td>КБе</td>
              <td>Екі цифрдан тұратын бенефициар коды: алушының резиденттігі мен экономика секторы.</td>
            </tr>
            <tr>
              <td>Төлем мақсатының коды (ТМК)</td>
              <td>Ұлттық Банк кестесі бойынша үш цифр: не үшін төленеді.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>КБе: бенефициардың қандай кодын көрсету керек</h2>
      <ul>
        <li>
          <strong>Неден тұрады.</strong> Ұлттық Банктің № {NBK_CODES_RULES.number} Қағидаларының 5-тармағы бойынша КБе
          екі таңбадан тұрады: бенефициардың резиденттік белгісі және экономика секторы. Резиденттік белгісі
          (6-тармақ): «1» резидент, «2» бейрезидент.
        </li>
        <li>
          <strong>ЖШС.</strong> Мемлекеттік емес қаржылық емес ұйым, 7-сектор, резидентте КБе 17.
        </li>
        <li>
          <strong>ЖК.</strong> Іс жүзінде көбіне 19 көрсетіледі (9-сектор, үй шаруашылықтары), бірақ кейбір банктер ЖК-ден
          17 де қабылдайды. Қағидалардың өзінде ЖК секторы аталмаған, сондықтан шотыңыздың нақты кодын банктен
          нақтылаңыз.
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
      <p>
        Кодтар Қағидаларға 2-қосымшадан алынған (2022 жылғы 27 тамыздағы № {NBK_CODES_RULES.appendix2RevisedBy.number}{' '}
        қаулымен берілген редакцияда, 2023 жылғы 1 қаңтардан бастап қолданылады). Шотта код сатып алушыға кеңес ретінде
        беріледі, ал төлем тапсырмасында оны түпкілікті төлеуші қояды.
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
        Бұл ойдан алынған деректер негізіндегі мысал. Жеткізуші {SCHET_EXAMPLE_SELLER.name} (ЖСН{' '}
        {SCHET_EXAMPLE_SELLER.bin}), сатып алушы {SCHET_EXAMPLE_BUYER.name} (БСН {SCHET_EXAMPLE_BUYER.bin}), №{' '}
        {SCHET_EXAMPLE_NUMBER} шот, {SCHET_EXAMPLE_DATE}. Төлем блогында: ЖСК {SCHET_EXAMPLE_IIK}, БСК {SCHET_EXAMPLE_BIK},
        КБе 19, ТМК 710 (тауарлар).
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
        Жеткізуші ҚҚС төлеушісі болса және бағалар салықпен көрсетілсе, жиынтық соманың астында «оның ішінде ҚҚС{' '}
        {SCHET_VAT_RATE}%» жолы беріледі: {formatTenge(ex.total)} × {SCHET_VAT_RATE} / {100 + SCHET_VAT_RATE} ={' '}
        <strong>{formatTenge(ex.vatTotal)}</strong>. ҚҚС-сыз сома: {formatTenge(ex.netTotal)}.
      </p>

      <h2>Тегін құрал не істейді</h2>
      <ul>
        <li>
          <strong>Не істейді.</strong> <Link href="/tools/kk/schet">Төлем шоты генераторы</Link> төлем тапсырмасына
          арналған блокты жинайды, БСК-ны банктер анықтамалығынан қояды, меншік нысаны бойынша КБе-ні ұсынады (өрісті
          түзетуге болады), жиынтық соманы және {SCHET_VAT_RATE}% ҚҚС-ты есептейді, соманы сөзбен жазады және PDF
          береді. Бланк орыс тілінде.
        </li>
      </ul>

      <p className="note">
        Дереккөздер, {checkedAt} тексерілді. Экономика секторларының және төлемдер мақсатының кодтарын қолдану
        қағидалары, ҚР Ұлттық Банкі Басқармасының 2016 жылғы 31 тамыздағы № {NBK_CODES_RULES.number} қаулысы, 5, 6-тармақтар,
        1 және 2-қосымшалар:{' '}
        <a href="https://adilet.zan.kz/kaz/docs/V1600014365" rel="noopener noreferrer">
          adilet.zan.kz/kaz/docs/V1600014365
        </a>
        . ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы № 562 бұйрығы:{' '}
        <a href="https://adilet.zan.kz/kaz/docs/V1200008265" rel="noopener noreferrer">
          adilet.zan.kz/kaz/docs/V1200008265
        </a>
        . Бұл шолу, салықтық немесе бухгалтерлік кеңес емес.
      </p>
    </GuideShell>
  )
}

import type { Metadata } from 'next'
import Link from 'next/link'
import GuideSampleDownload from '@/components/tools/GuideSampleDownload'
import GuideShell from '../../GuideShell'
import { getGuide, guideAlternates, guideMetaTitle } from '@/lib/guides'
import {
  AVR_APPENDIX,
  AVR_CHECKED,
  AVR_COLUMNS,
  AVR_EXAMPLE_CONTRACT,
  AVR_EXAMPLE_CUSTOMER,
  AVR_EXAMPLE_DATE,
  AVR_EXAMPLE_EXECUTOR,
  AVR_EXAMPLE_NUMBER,
  AVR_FOOTER_FIELDS,
  AVR_GUIDE,
  AVR_HEADER_FIELDS,
  AVR_RULES_POINT,
  AVR_VAT_RATE,
  avrExample,
} from '@/lib/avrR1'
import {
  ACCOUNTING_RULES,
  FREE_TOOL_QUARTER_LIMIT,
  NO_ACCOUNTING_INCOME_LIMIT_MRP,
  NO_ACCOUNTING_INCOME_LIMIT_TENGE,
  ORDER_562,
  formatMoney,
} from '@/lib/nakladnayaZ2'
import { MRP_2026, formatNumber, formatTenge } from '@/lib/mrp'
import { formatKkDate } from '@/lib/seoLaunch'

// kk: вычитка носителем ждёт основателя (плашка «мәтін тексеріліп жатыр» из kkReview.ts).
// Мәтін мен сандар src/lib/avrR1.ts ішінде, бағандардың қазақша атаулары № 562 бұйрықтың
// қазақ тіліндегі мәтіні бойынша (Ж-1 нысаны).
const guide = getGuide('akt-vypolnennyh-rabot-obrazec') ?? AVR_GUIDE

export const metadata: Metadata = {
  title: guideMetaTitle(guide.kk.title),
  description: guide.kk.description,
  keywords:
    'АВР қазақша, орындалған жұмыстар актісі үлгісі, ОЖА үлгісі, Ж-1 нысаны, Р-1 нысаны, орындалған жұмыстар актісін қалай толтыру, ОЖА ҚҚС-пен, ЖК орындалған жұмыстар актісі',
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
  const ex = avrExample()
  const checked = formatKkDate(AVR_CHECKED)
  const mrp = formatTenge(MRP_2026)
  return (
    <GuideShell guide={guide} lang="kk">
      <p className="lead">
        Төменде Ж-1 (Р-1) нысаны бағандар бойынша: қызмет бойынша не жазу, ҚҚС-ты қалай көрсету, кім қол қояды.
        Деректер {checked} күні № {ORDER_562.number} бұйрықтың және Бухгалтерлік есеп жүргізу қағидаларының мәтіні
        бойынша тексерілді. Бланкіні тегін <Link href="/tools/kk/avr">ОЖА генераторында</Link> толтыруға болады, ал
        актінің шоттан және жүкқұжаттан айырмашылығы{' '}
        <Link href="/guides/kk/dokumenty-ip-kazakhstan">шот, ОЖА, жүкқұжат және КҰ</Link> мақаласында талданған.
      </p>
      <GuideSampleDownload lang="kk" tool="avr" />

      <h2>Бұл қандай құжат және қандай нысан қолданылады</h2>
      <ul>
        <li>
          <strong>Нысанның атауы мен нөмірі.</strong> «Орындалған жұмыстардың (көрсетілген қызметтердің) актілері», Ж-1
          нысаны (бұйрықтың орыс тіліндегі мәтінінде Р-1). Бланк ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы №{' '}
          {ORDER_562.number} «Бастапқы есепке алу құжаттарының нысандарын бекіту туралы» бұйрығына {AVR_APPENDIX.number}
          -қосымшада берілген. Қосымша 2013 жылғы 19 тамыздағы № {AVR_APPENDIX.addedBy.number} бұйрықпен қосылған және
          2014 жылғы 27 қазандағы № {AVR_APPENDIX.revisedBy.number} бұйрықпен берілген редакцияда қолданылады.
        </li>
        <li>
          <strong>Не үшін керек.</strong> Бухгалтерлік есеп жүргізу қағидалары (Қаржы министрінің 2015 жылғы 31 наурыздағы
          № {ACCOUNTING_RULES.number} бұйрығы, {AVR_RULES_POINT}-тармақ): орындалған жұмыстарды (көрсетілген
          қызметтерді) қабылдау-тапсыру үшін № {ORDER_562.number} бұйрықтың нысанындағы акт қолданылады. Оны
          шаруашылық операцияның жасалғанын растау үшін орындаушы жасайды.
        </li>
        <li>
          <strong>Нысан қашан келмейді.</strong> Құрылыс-монтаж жұмыстары: нысанның ескертпесі де, Қағидалардың{' '}
          {AVR_RULES_POINT}-тармағы да оларды тікелей алып тастайды. Тауар үшін басқа құжат керек,{' '}
          <Link href="/guides/kk/nakladnaya-na-otpusk-zapasov-obrazec">З-2 жүкқұжаты</Link>.
        </li>
        <li>
          <strong>2026 жылғы өзгерістер.</strong> 2026 жылғы мамырда Ашық НҚА порталында № {ORDER_562.number} бұйрықтың
          нысандарын 2026 жылғы Конституцияға сәйкестендіретін Қаржы министрлігі бұйрығының жобасы талқыланды. {checked}{' '}
          күні біз оқыған Әділет сайтындағы мәтінде Ж-1 нысаны бұрынғы редакцияда. Басып шығармас бұрын қолданыстағы
          редакциямен салыстырыңыз.
        </li>
      </ul>

      <h2>ОЖА кімге және қашан керек</h2>
      <ul>
        <li>
          <strong>Жұмыстар мен қызметтерді орындаушыға: ЖК-ге және заңды тұлғаға.</strong> Акт жұмыстың істелгенін және
          тапсырыс берушінің қабылдағанын растайды: кеңес беру, жөндеу, дизайн, маркетинг, аутсорсинг және басқа
          қызметтер.
        </li>
        <li>
          <strong>Бухгалтерия жүргізбейтін оңайлатылған декларациядағы ЖК-ге де.</strong> Бухгалтерлік есеп туралы заң
          (2-баптың 2-тармағы) жылдық табысы {formatNumber(NO_ACCOUNTING_INCOME_LIMIT_MRP)} АЕК-тен (АЕК {mrp} болғанда{' '}
          {formatTenge(NO_ACCOUNTING_INCOME_LIMIT_TENGE)}) аспайтын, ҚҚС төлеушісі емес және табиғи монополия субъектісі
          емес ЖК-ге есеп жүргізбеуге рұқсат береді. Бірақ бастапқы құжаттарды жасау мен сақтау одан тікелей алып
          тасталған: акт бәрібір керек.
        </li>
        <li>
          <strong>Қашан жасау керек.</strong> Бастапқы құжат операция жасалған сәтте немесе ол аяқталғаннан кейін бірден
          жасалады (заңның 7-бабының 4-тармағы). Құжаттың тілі: қазақ және (немесе) орыс тілі (Қағидалардың
          24-тармағы).
        </li>
        <li>
          <strong>Төлем шоты мен ЭШФ басқа құжаттар.</strong> Шот төлеуді сұрайды, акт жұмыстың қабылданғанын
          растайды, ал электрондық шот-фактура ЭШФ жүйесіндегі салықтық құжат. ЭШФ-ты кім жазуға міндетті,{' '}
          <Link href="/guides/kk/esf-kazakhstan-2026">ЭШФ нұсқаулығында</Link> талданған.
        </li>
      </ul>

      <h2>Қызмет бойынша ОЖА-ға не жазу керек</h2>
      <ul>
        <li>
          <strong>Атауы шарттағыдай, кезеңімен.</strong> Мысалы: «2026 жылғы қарашадағы сату жөніндегі менеджер
          қызметтері», «2026 жылғы қазандағы бухгалтерлік сүйемелдеу», «№ 2 тапсырма бойынша логотип әзірлеу».
        </li>
        <li>
          <strong>Кіші түрлері жеке жолмен.</strong> Шартта немесе тапсырмада жұмыстар кезеңдерге бөлінсе, әр кезең өз
          сомасымен жеке жолға жазылады.
        </li>
        <li>
          <strong>Бірлігі мен саны.</strong> Абоненттік қызметке ай, сағаттық қызметке сағат, бір реттік жұмысқа
          «қызмет» немесе «жұмыс», көлем өлшенетін жерде физикалық бірлік (м², дана).
        </li>
        <li>
          <strong>Қызмет бойынша есеп.</strong> Маркетингтік, кеңестік, ғылыми немесе басқа қызмет бойынша есеп болса,
          оның күні, нөмірі және парақтар саны 4-бағанға жазылады, ал есептің өзі қоса беріледі: «Қосымша» жолында
          нысан оны болған жағдайда міндетті деп атайды.
        </li>
        <li>
          <strong>Күндер.</strong> 3-баған (орындалған күні) нысанның ескертпесі бойынша жұмыстар әртүрлі кезеңде
          жүрсе немесе актіге қол қойылған күннен басқа күні орындалса толтырылады.
        </li>
      </ul>

      <h2>Ж-1 (Р-1) нысаны бағандар бойынша</h2>
      <p className="note">
        Бағандардың атаулары № {ORDER_562.number} бұйрықтың қазақ тіліндегі мәтініндегі {AVR_APPENDIX.number}
        -қосымша бойынша берілген. Әр бағанға не жазу керегі нысанның ескертпелері, Қағидалар және бухгалтерлік есеп
        туралы заң бойынша түсіндірілген; олар үнсіз қалған жерде солай айтылған.
      </p>

      <h3>Бланкінің жоғарғы бөлігі</h3>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Бланкідегі жол</th>
              <th>Қалай толтыру</th>
            </tr>
          </thead>
          <tbody>
            {AVR_HEADER_FIELDS.map(f => (
              <tr key={f.key}>
                <td>{f.kk.label}</td>
                <td>{f.kk.how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Жұмыстар (қызметтер) кестесі, 1-8 бағандар</h3>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Баған №</th>
              <th>Бланкідегі атауы</th>
              <th>Қалай толтыру</th>
            </tr>
          </thead>
          <tbody>
            {AVR_COLUMNS.map(c => (
              <tr key={c.key}>
                <td className="tabular-nums">{c.n}</td>
                <td>{c.kk.label}</td>
                <td>{c.kk.how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Кестенің астында және қолтаңбалар</h3>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Бланкідегі жол</th>
              <th>Қалай толтыру</th>
            </tr>
          </thead>
          <tbody>
            {AVR_FOOTER_FIELDS.map(f => (
              <tr key={f.key}>
                <td>{f.kk.label}</td>
                <td>{f.kk.how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>ҚҚС-пен және ҚҚС-сыз ОЖА</h2>
      <ul>
        <li>
          <strong>Нысанда ҚҚС үшін баған жоқ.</strong> Ж-1 кестесінде тек саны, бағасы және сомасы бар. ҚҚС төлеушісі
          салықты жиынның астында қосымша жолмен көрсете алады: біздің құрал солай жасайды, ол «В том числе НДС{' '}
          {AVR_VAT_RATE}%» деп басады (бланк орыс тілінде).
        </li>
        <li>
          <strong>Салық сомадан бөлінеді, үстінен қосылмайды.</strong> Бағалар ҚҚС-пен көрсетілсе: сома ×{' '}
          {AVR_VAT_RATE} / {100 + AVR_VAT_RATE}, теңгеге дейін дөңгелектеп.
        </li>
        <li>
          <strong>ҚҚС төлеушісі болмасаңыз,</strong> салық жолы қосылмайды, бағалар салықсыз жазылады.
        </li>
      </ul>

      <h2>Сандармен толтыру мысалы</h2>
      <p className="note">
        Бұл ойдан шығарылған деректердегі мысал, біреудің нақты актісі емес. Орындаушы {AVR_EXAMPLE_EXECUTOR.name} (БСН{' '}
        {AVR_EXAMPLE_EXECUTOR.bin}), тапсырыс беруші {AVR_EXAMPLE_CUSTOMER.name} (БСН {AVR_EXAMPLE_CUSTOMER.bin}), №{' '}
        {AVR_EXAMPLE_CONTRACT.number} шарт, {AVR_EXAMPLE_CONTRACT.date}, № {AVR_EXAMPLE_NUMBER} акт, {AVR_EXAMPLE_DATE}.
        Есептер мен тапсырыс берушінің материалдары жоқ, 3 және 4-бағандар бос: жұмыстар актіге қол қойылған күні
        аяқталған.
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>1</th>
              <th>2, жұмыстардың (қызметтердің) атауы</th>
              <th>5, бірлік</th>
              <th>6, саны</th>
              <th>7, бағасы</th>
              <th>8, сомасы</th>
            </tr>
          </thead>
          <tbody>
            {ex.lines.map(l => (
              <tr key={l.n}>
                <td className="tabular-nums">{l.n}</td>
                <td>{l.nameKk}</td>
                <td>{l.unitKk}</td>
                <td className="tabular-nums">{l.qty}</td>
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
        Біздің құрал кестенің астына соманы сөзбен де жазады (бланк орыс тілінде). Ж-1 нысанының өзінде мұндай жол
        жоқ, бұл қосымша деректеме. Қолтаңбалар: «Тапсырған (Орындаушы)» жолына ЖК, «Қабылдаған (Тапсырыс беруші)»
        жолына ЖШС директоры қол қояды, содан кейін қол қойылған күні.
      </p>

      <h3>Орындаушы ҚҚС төлеушісі болса</h3>
      <p>
        Сол қызметтер, бағалар ҚҚС {AVR_VAT_RATE}%-пен. Жиынның астында «оның ішінде ҚҚС {AVR_VAT_RATE}%» жолы:{' '}
        {formatTenge(ex.total)} × {AVR_VAT_RATE} / {100 + AVR_VAT_RATE} = <strong>{formatTenge(ex.vatTotal)}</strong>.
        ҚҚС-сыз қызметтердің құны {formatTenge(ex.netTotal)}.
      </p>

      <h2>Қолтаңбалар, мөр, даналар, түзетулер</h2>
      <ul>
        <li>
          <strong>Кім қол қояды.</strong> «Тапсырған (Орындаушы)» және «Қабылдаған (Тапсырыс беруші)»: лауазымы, қолы,
          қолды таратып жазу. Қол қою құқығы бар адамдарды ЖК немесе ұйымның басшылығы айқындайды (заңның 10-бабы).
        </li>
        <li>
          <strong>Мөр.</strong> Бастапқы құжаттар мөр болған жағдайда ғана мөрмен бекітіледі (Қағидалардың 24-тармағы).
        </li>
        <li>
          <strong>Даналар.</strong> Актінің даналар санын № {ORDER_562.number} бұйрық та, Қағидалар да атамайды; іс
          жүзінде акт әр тарапқа керек.
        </li>
        <li>
          <strong>Түзетулер.</strong> Қағаз құжатқа түзету операция қатысушыларының келісімі бойынша ғана енгізіледі,
          оны сол адамдардың қолтаңбалары мен түзету күні растайды (заңның 7-бабы, 7-тармағы; Қағидалардың
          25-тармағы). Электрондық құжатты түзету үшін «исправлено» белгісі бар жаңа түзетілген құжат жасалады;
          бұрынғысы «аннулирован» мәртебесімен сақталады.
        </li>
      </ul>

      <h2>Тегін құрал не істейді, не істемейді</h2>
      <ul>
        <li>
          <strong>Не істейді.</strong> <Link href="/tools/kk/avr">ОЖА генераторында</Link> орындаушыны, тапсырыс
          берушіні, актінің нөмірі мен күнін, шартты, ҚҚС режимін және қызметтерді бірлігімен, санымен, бағасымен
          енгізесіз. Ол жиынды және ҚҚС {AVR_VAT_RATE}%-ды есептейді, соманы сөзбен жазады және Р-1 бланкісін А4
          парағында көлденең ашады. Бланк орыс тілінде.
        </li>
        <li>
          <strong>Не істемейді.</strong> 4-бағанды (есеп), «Тапсырыс берушіден алынған қорлар» жолын және қосымшаның
          парақтар санын толтырмайды: қажет болса, қолмен жазылады. 3-бағанға актінің күнін басады.
        </li>
        <li>
          <strong>Тегін нұсқаның шектеулері.</strong> Бір қосылымнан тоқсанына {FREE_TOOL_QUARTER_LIMIT} актіге дейін,
          бланкіде INVOICES.KZ белгісі, қолтаңба мен мөрсіз.
        </li>
        <li>
          <strong>Кабинетте.</strong> Про тарифінде актіні жазылған шоттан жасауға болады: деректемелер мен қызметтер
          одан алынады, ал профильдегі қолтаңба мен мөрді жүктеген болсаңыз, қалауыңыз бойынша қосылады.
        </li>
      </ul>

      <p className="note">
        Дереккөздер, {checked} күні тексерілді. ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы № {ORDER_562.number}{' '}
        бұйрығы, {AVR_APPENDIX.number}-қосымша (Ж-1 нысаны):{' '}
        <a href="https://adilet.zan.kz/kaz/docs/V1200008265" rel="noopener noreferrer">
          adilet.zan.kz/kaz/docs/V1200008265
        </a>
        . Бухгалтерлік есеп жүргізу қағидалары, Қаржы министрінің 2015 жылғы 31 наурыздағы № {ACCOUNTING_RULES.number}{' '}
        бұйрығы, 24, 25, {AVR_RULES_POINT}-тармақтар:{' '}
        <a href="https://adilet.zan.kz/kaz/docs/V1500010954" rel="noopener noreferrer">
          adilet.zan.kz/kaz/docs/V1500010954
        </a>
        . «Бухгалтерлік есеп пен қаржылық есептілік туралы» ҚР Заңы, 2, 7, 10, 11-баптар:{' '}
        <a href="https://adilet.zan.kz/kaz/docs/Z070000234_" rel="noopener noreferrer">
          adilet.zan.kz/kaz/docs/Z070000234_
        </a>
        . Басып шығармас бұрын бұйрықтың қолданыстағы редакциясымен салыстырыңыз. Бұл шолу, салықтық немесе
        бухгалтерлік кеңес емес.
      </p>
    </GuideShell>
  )
}

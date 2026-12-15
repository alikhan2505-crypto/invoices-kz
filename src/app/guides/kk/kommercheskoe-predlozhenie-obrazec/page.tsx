import type { Metadata } from 'next'
import Link from 'next/link'
import GuideShell from '../../GuideShell'
import GuideSampleDownload from '@/components/tools/GuideSampleDownload'
import { getGuide, guideAlternates, guideMetaTitle } from '@/lib/guides'
import {
  CIVIL_CODE,
  KP_CHECKED,
  KP_EXAMPLE_DATE,
  KP_EXAMPLE_NOTE_KK,
  KP_EXAMPLE_NUMBER,
  KP_EXAMPLE_VALID_UNTIL,
  KP_GUIDE,
  KP_VAT_RATE,
  kpExample,
} from '@/lib/kpObrazec'
import { formatMoney } from '@/lib/nakladnayaZ2'
import { formatTenge } from '@/lib/mrp'
import { formatKkDate } from '@/lib/seoLaunch'

// kk: вычитка носителем ждёт основателя (плашка «мәтін тексеріліп жатыр» из kkReview.ts).
// Термины по вычитке 29.11.2026: ОЖА, консультациялық, жиынтық сома; КҰ как в инструменте /tools/kk/kp.
const guide = getGuide('kommercheskoe-predlozhenie-obrazec') ?? KP_GUIDE

export const metadata: Metadata = {
  title: guideMetaTitle(guide.kk.title),
  description: guide.kk.description,
  keywords:
    'коммерциялық ұсыныс үлгісі, коммерциялық ұсыныс қазақша, коммерциялық ұсыныс жазу, коммерциялық ұсыныс ЖК үшін, коммерциялық ұсыныс ҚҚС-пен 2026, оферта деген не',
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
  const ex = kpExample()
  // «2026 жылғы 15 желтоқсан» + «-да»: «желтоқсанда». Ай жіңішке болса (сәуір, шілде), жалғау «-де» болады.
  const checkedAt = `${formatKkDate(KP_CHECKED)}да`
  return (
    <GuideShell guide={guide} lang="kk">
      <p className="lead">
        Төменде коммерциялық ұсыныстың неден тұратыны, ҚҚС пен жарамдылық мерзімін қалай көрсету керегі және мұндай
        ұсыныстың қашан оферта болатыны бөліктер бойынша көрсетілген. Азаматтық кодекс баптары {checkedAt} тексерілді.
        Ұсынысты тегін <Link href="/tools/kk/kp">коммерциялық ұсыныс генераторында</Link> жасауға болады, ал оның
        шоттан және актіден айырмашылығы <Link href="/guides/kk/dokumenty-ip-kazakhstan">шот, ОЖА, жүкқұжат және КҰ</Link>{' '}
        мақаласында түсіндірілген.
      </p>
      <GuideSampleDownload lang="kk" tool="kp" />

      <h2>Бұл қандай құжат</h2>
      <ul>
        <li>
          <strong>Нысаны жоқ.</strong> ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы № 562 бұйрығындағы бастапқы
          есептік құжаттардың 51 нысанының арасында коммерциялық ұсыныс жоқ. Оны еркін нысанда жасайды.
        </li>
        <li>
          <strong>Ұсыныстың міндеті.</strong> Не ұсынатыныңызды, қанша тұратынын және қандай шарттармен екенін қысқа әрі
          артық сөзсіз көрсету, сонда клиент «иә» деп жауап бере алады немесе нені өзгерту керегін айтады.
        </li>
        <li>
          <strong>Одан кейін не болады.</strong> Келіскеннен кейін{' '}
          <Link href="/guides/kk/schet-na-oplatu-obrazec">төлем шоты</Link> ресімделеді, ал жұмыстан кейін{' '}
          <Link href="/guides/kk/akt-vypolnennyh-rabot-obrazec">орындалған жұмыстар актісі (ОЖА)</Link> немесе{' '}
          <Link href="/guides/kk/nakladnaya-na-otpusk-zapasov-obrazec">З-2 жүкқұжаты</Link> жасалады.
        </li>
      </ul>

      <h2>Коммерциялық ұсыныс неден тұрады</h2>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Бөлік</th>
              <th>Не жазылады</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Тақырып бөлігі</td>
              <td>Жеткізушінің атауы, БСН немесе ЖСН, мекенжайы, телефоны және поштасы. Ұсыныстың кімнен екені сонда түсінікті болады.</td>
            </tr>
            <tr>
              <td>Нөмір мен күн</td>
              <td>Ұсыныстың нөмірі және құрастырылған күні. Жарамдылық мерзімі осы күннен есептеледі.</td>
            </tr>
            <tr>
              <td>Алушы</td>
              <td>Ұйымның атауы немесе клиенттің аты. Нақты тұлғаға жолданған ұсыныс жаппай жіберілгеннен заңды тұрғыдан салмақтырақ.</td>
            </tr>
            <tr>
              <td>Позициялар</td>
              <td>Нақты не ұсынылатыны: атауы, саны, бірлігі, бағасы, сомасы. Бір позиция бір жолда.</td>
            </tr>
            <tr>
              <td>Жиынтық сома және ҚҚС</td>
              <td>Жалпы сома және ҚҚС туралы жол. Бағалардың ҚҚС-пен немесе ҚҚС-сыз екенін тікелей жазыңыз, әйтпесе клиент өзінше түсінеді.</td>
            </tr>
            <tr>
              <td>Шарттар</td>
              <td>Орындау немесе жеткізу мерзімі, төлем тәртібі, жеткізу, кепілдік. Шешімге әсер ететін барлық нәрсе.</td>
            </tr>
            <tr>
              <td>Жарамдылық мерзімі</td>
              <td>Баға мен шарттар қай күнге дейін күшінде қалады.</td>
            </tr>
            <tr>
              <td>Қол</td>
              <td>Ұсыныс жасаған адамның аты мен лауазымы және жауап беруге арналған байланыс.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>Коммерциялық ұсыныс қашан оферта болады</h2>
      <ul>
        <li>
          <strong>Оферта.</strong> ҚР Азаматтық кодексінің {CIVIL_CODE.articleOffer}-бабы бойынша бір немесе бірнеше
          нақты тұлғаға жасалған шарт жасасу туралы ұсыныс жеткілікті анық болса және қабылданған жағдайда өзін
          міндеттелген деп санауға ниетін білдірсе, оферта деп танылады. Шарттың елеулі шарттары немесе оларды анықтау
          тәртібі көрсетілсе, ол жеткілікті анық болады.
        </li>
        <li>
          <strong>Сіз үшін мұның мәні.</strong> Оферта адресат алған сәттен бастап міндеттейді, ал қабылдау мерзімі
          ішінде оны қайтарып алуға болмайды, егер офертаның өзінде өзгеше көрсетілмесе. Сондықтан баға мен жарамдылық
          мерзімін саналы түрде көрсетіңіз, ал болжамды сандарды «болжамды» деген сөзбен белгілеңіз.
        </li>
        <li>
          <strong>Жаппай жіберу.</strong> Белгісіз тұлғалар тобына жолданған жарнама мен өзге де ұсыныстар, егер ұсыныста
          өзгеше тікелей көрсетілмесе, оферта жасауға шақыру деп есептеледі.
        </li>
        <li>
          <strong>Қалай қабылданады.</strong> {CIVIL_CODE.articleAcceptance}-бап: акцепт толық және сөзсіз болуы тиіс,
          үнсіздік акцепт болып саналмайды, ал қабылдау мерзімі ішінде көрсетілген соманы төлеу, егер офертада өзгеше
          көрсетілмесе, акцепт болып есептеледі.
        </li>
      </ul>

      <h2>Сандармен мысал</h2>
      <p className="note">
        Бұл ойдан алынған деректер негізіндегі мысал, PDF үлгісіндегідей. № {KP_EXAMPLE_NUMBER} ұсыныс, {KP_EXAMPLE_DATE},{' '}
        {KP_EXAMPLE_VALID_UNTIL} дейін жарамды. {KP_EXAMPLE_NOTE_KK}
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>№</th>
              <th>Атауы</th>
              <th>Саны</th>
              <th>Бірлік</th>
              <th>ҚҚС-пен бағасы</th>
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
        Жеткізуші ҚҚС төлеушісі және бағалар салықпен көрсетілген, сондықтан жиынтық соманың астында «оның ішінде ҚҚС{' '}
        {KP_VAT_RATE}%» жолы беріледі: {formatTenge(ex.total)} × {KP_VAT_RATE} / {100 + KP_VAT_RATE} ={' '}
        <strong>{formatTenge(ex.vatTotal)}</strong>. ҚҚС-сыз сома: {formatTenge(ex.netTotal)}. Төлеуші болмасаңыз, ҚҚС
        жолын жазбайды, ал бағалардың ҚҚС-сыз екенін көрсетеді.
      </p>

      <h2>Тегін құрал не істейді</h2>
      <ul>
        <li>
          <strong>Не істейді.</strong> <Link href="/tools/kk/kp">Коммерциялық ұсыныс генераторы</Link> сіздің
          деректеріңіз бар тақырып бөлігін, позициялар кестесін, жиынтық сома мен {KP_VAT_RATE}% ҚҚС-ты, шарттар мен
          жарамдылық мерзімін (әдепкі бойынша 30 күн) жинайды және PDF-ті орыс, қазақ немесе ағылшын тілінде береді.
        </li>
        <li>
          <strong>Одан әрі.</strong> Клиент келіскенде төлем шотын <Link href="/tools/kk/schet">шот генераторында</Link>,
          ал жұмыстан кейін актіні <Link href="/tools/kk/avr">ОЖА генераторында</Link> жинауға болады.
        </li>
      </ul>

      <h2>Жиі кездесетін қателер</h2>
      <ul>
        <li>
          <strong>Жарамдылық мерзімі жоқ.</strong> Клиент жарты жылдан кейін ескі бағамен оралады, ал сіз оны ұстау
          керек пе, жоқ па, білмейсіз.
        </li>
        <li>
          <strong>Баға ҚҚС-пен бе, ҚҚС-сыз ба, түсініксіз.</strong> 16% айырмашылық келісу кезінде емес, төлеу кезінде
          шығады.
        </li>
        <li>
          <strong>Төлем шарттары мен мерзімдері жоқ.</strong> Клиент бұл сұрақтарды бірінші жауабында қояды, оларды
          алдын ала жабу жақсы.
        </li>
        <li>
          <strong>Нақты клиент орнына «барлығына» арналған ұсыныс.</strong> Клиенттің атауын және оның міндетіне бірнеше
          жол қосыңыз, сонда ұсынысты соңына дейін оқиды.
        </li>
        <li>
          <strong>Белгісіз болжамды баға.</strong> Жиынтық сома өзгеруі мүмкін болса, ұсыныста соны жазыңыз.
        </li>
      </ul>

      <p className="note">
        Дереккөздер, {checkedAt} тексерілді. Қазақстан Республикасының Азаматтық кодексі (Жалпы бөлім),{' '}
        {CIVIL_CODE.articleOffer}-бап «Оферта» және {CIVIL_CODE.articleAcceptance}-бап «Акцепт»:{' '}
        <a href={`https://adilet.zan.kz/kaz/docs/${CIVIL_CODE.docId}`} rel="noopener noreferrer">
          adilet.zan.kz/kaz/docs/{CIVIL_CODE.docId}
        </a>
        . ҚР Қаржы министрінің 2012 жылғы 20 желтоқсандағы № 562 бұйрығы:{' '}
        <a href="https://adilet.zan.kz/kaz/docs/V1200008265" rel="noopener noreferrer">
          adilet.zan.kz/kaz/docs/V1200008265
        </a>
        . Бұл шолу, заңдық, салықтық немесе бухгалтерлік кеңес емес.
      </p>
    </GuideShell>
  )
}

import type { Metadata } from 'next'
import Link from 'next/link'
import GuideShell from '../GuideShell'
import GuideSampleDownload from '@/components/tools/GuideSampleDownload'
import { getGuide, guideAlternates, guideMetaTitle } from '@/lib/guides'
import {
  CIVIL_CODE,
  KP_CHECKED,
  KP_EXAMPLE_DATE,
  KP_EXAMPLE_NOTE_RU,
  KP_EXAMPLE_NUMBER,
  KP_EXAMPLE_VALID_UNTIL,
  KP_GUIDE,
  KP_VAT_RATE,
  kpExample,
} from '@/lib/kpObrazec'
import { formatMoney } from '@/lib/nakladnayaZ2'
import { formatTenge } from '@/lib/mrp'
import { formatRuDate } from '@/lib/seoLaunch'

// Данные, цитаты статей Гражданского кодекса и дата проверки лежат в src/lib/kpObrazec.ts.
const guide = getGuide('kommercheskoe-predlozhenie-obrazec') ?? KP_GUIDE

export const metadata: Metadata = {
  title: guideMetaTitle(guide.ru.title),
  description: guide.ru.description,
  keywords:
    'коммерческое предложение образец, коммерческое предложение образец рк, коммерческое предложение от ип образец, коммерческое предложение шаблон, коммерческое предложение с ндс 2026, срок действия коммерческого предложения',
  alternates: {
    canonical: `https://invoices.kz/guides/${guide.slug}`,
    languages: guideAlternates(guide.slug),
  },
  openGraph: {
    type: 'article',
    locale: 'ru_KZ',
    url: `https://invoices.kz/guides/${guide.slug}`,
    siteName: 'INVOICES.KZ',
    title: guide.ru.title,
    description: guide.ru.description,
    images: [{ url: 'https://invoices.kz/og-image.png', width: 1200, height: 630, alt: guide.ru.title }],
  },
}

export default function Page() {
  const ex = kpExample()
  const checked = formatRuDate(KP_CHECKED)
  return (
    <GuideShell guide={guide} lang="ru">
      <p className="lead">
        Ниже по частям, из чего состоит коммерческое предложение, как показать НДС и срок действия и когда такое
        предложение становится офертой. Статьи Гражданского кодекса проверены {checked}. Составить КП можно в
        бесплатном <Link href="/tools/kp">генераторе коммерческого предложения</Link>, а чем КП отличается от счёта и
        акта, разобрано в статье <Link href="/guides/dokumenty-ip-kazakhstan">счёт, АВР, накладная и КП</Link>.
      </p>
      <GuideSampleDownload lang="ru" tool="kp" />

      <h2>Что это за документ</h2>
      <ul>
        <li>
          <strong>Формы нет.</strong> Среди 51 формы первичных учётных документов из приказа Министра финансов РК от 20
          декабря 2012 года № 562 коммерческого предложения нет. Его составляют в свободной форме.
        </li>
        <li>
          <strong>Задача КП.</strong> Коротко и без воды показать, что вы предлагаете, за сколько и на каких условиях,
          чтобы клиент мог ответить «да» или назвать, что поменять.
        </li>
        <li>
          <strong>Что идёт дальше.</strong> После согласия оформляют <Link href="/guides/schet-na-oplatu-obrazec">счёт
          на оплату</Link>, а после работы <Link href="/guides/akt-vypolnennyh-rabot-obrazec">акт выполненных работ</Link>{' '}
          или <Link href="/guides/nakladnaya-na-otpusk-zapasov-obrazec">накладную З-2</Link>.
        </li>
      </ul>

      <h2>Из чего состоит коммерческое предложение</h2>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Часть</th>
              <th>Что написать</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Шапка</td>
              <td>Название, БИН или ИИН, адрес, телефон и почта поставщика. Так клиент понимает, от кого предложение.</td>
            </tr>
            <tr>
              <td>Номер и дата</td>
              <td>Номер предложения и дата составления. От даты считается срок действия.</td>
            </tr>
            <tr>
              <td>Адресат</td>
              <td>Название организации или имя клиента. Предложение, адресованное конкретному лицу, юридически весит больше рассылки всем подряд.</td>
            </tr>
            <tr>
              <td>Позиции</td>
              <td>Что именно предлагаете: название, количество, единица, цена, сумма. Одна строка на одну позицию.</td>
            </tr>
            <tr>
              <td>Итог и НДС</td>
              <td>Общая сумма и строка про НДС. Прямо напишите, цены с НДС или без, иначе клиент поймёт по-своему.</td>
            </tr>
            <tr>
              <td>Условия</td>
              <td>Срок выполнения или поставки, порядок оплаты, доставка, гарантия. Всё, что влияет на решение.</td>
            </tr>
            <tr>
              <td>Срок действия</td>
              <td>До какой даты цена и условия остаются в силе.</td>
            </tr>
            <tr>
              <td>Подпись</td>
              <td>Имя и должность того, кто предлагает, и контакты для ответа.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>Когда коммерческое предложение становится офертой</h2>
      <ul>
        <li>
          <strong>Оферта.</strong> По статье {CIVIL_CODE.articleOffer} Гражданского кодекса РК офертой признаётся
          предложение о заключении договора, сделанное одному или нескольким конкретным лицам, если оно достаточно
          определённо и выражает намерение считать себя связанным в случае принятия. Достаточно определённо оно, когда
          указаны существенные условия договора или порядок их определения.
        </li>
        <li>
          <strong>Что это значит для вас.</strong> Оферта связывает с момента получения адресатом, и в течение срока для
          принятия её нельзя отозвать, если иное не оговорено в самой оферте. Поэтому цену и срок действия указывают
          осознанно, а ориентировочные цифры помечают словом «ориентировочно».
        </li>
        <li>
          <strong>Рассылка всем подряд.</strong> Реклама и иные предложения, адресованные неопределённому кругу лиц,
          рассматриваются как приглашение делать оферты, если иное прямо не указано в предложении.
        </li>
        <li>
          <strong>Как принимают.</strong> Статья {CIVIL_CODE.articleAcceptance}: акцепт должен быть полным и
          безоговорочным, молчание акцептом не считается, а оплата указанной суммы в срок для принятия считается
          акцептом, если иное не указано в оферте.
        </li>
      </ul>

      <h2>Пример с цифрами</h2>
      <p className="note">
        Это пример на выдуманных данных, такой же, как в образце PDF. Предложение № {KP_EXAMPLE_NUMBER} от{' '}
        {KP_EXAMPLE_DATE}, действительно до {KP_EXAMPLE_VALID_UNTIL}. {KP_EXAMPLE_NOTE_RU}
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>№</th>
              <th>Наименование</th>
              <th>Кол-во</th>
              <th>Ед.</th>
              <th>Цена с НДС</th>
              <th>Сумма</th>
            </tr>
          </thead>
          <tbody>
            {ex.lines.map(l => (
              <tr key={l.n}>
                <td className="tabular-nums">{l.n}</td>
                <td>{l.name}</td>
                <td className="tabular-nums">{l.qty}</td>
                <td>{l.unit}</td>
                <td className="tabular-nums">{formatMoney(l.price)}</td>
                <td className="tabular-nums">{formatMoney(l.amount)}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={5}>Итого</td>
              <td className="tabular-nums">
                <strong>{formatMoney(ex.total)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Поставщик плательщик НДС, цены указаны с налогом, поэтому под итогом строка «в том числе НДС {KP_VAT_RATE}%»:{' '}
        {formatTenge(ex.total)} × {KP_VAT_RATE} / {100 + KP_VAT_RATE} = <strong>{formatTenge(ex.vatTotal)}</strong>, без
        НДС {formatTenge(ex.netTotal)}. Если вы не плательщик, строку с НДС не пишут и отмечают, что цены без НДС.
      </p>

      <h2>Что делает бесплатный инструмент</h2>
      <ul>
        <li>
          <strong>Что делает.</strong> <Link href="/tools/kp">Генератор коммерческого предложения</Link> собирает шапку с
          вашими данными, таблицу позиций, итог и НДС {KP_VAT_RATE}%, условия и срок действия (по умолчанию 30 дней) и
          выдаёт PDF на русском, казахском или английском.
        </li>
        <li>
          <strong>Дальше.</strong> Когда клиент согласился, счёт на оплату собирается в{' '}
          <Link href="/tools/schet">генераторе счёта</Link>, а акт или накладная после работы в{' '}
          <Link href="/tools/avr">генераторе АВР</Link> и <Link href="/tools/nakladnaya">генераторе накладной</Link>.
        </li>
      </ul>

      <h2>Типичные ошибки</h2>
      <ul>
        <li>
          <strong>Нет срока действия.</strong> Клиент вернётся через полгода к старой цене, а вы не знаете, держать её
          или нет.
        </li>
        <li>
          <strong>Непонятно, с НДС цена или без.</strong> Разница в 16% всплывает при оплате, а не при согласовании.
        </li>
        <li>
          <strong>Нет условий оплаты и сроков.</strong> Клиент задаёт эти вопросы в первом же ответе, лучше закрыть их
          заранее.
        </li>
        <li>
          <strong>Предложение «всем» вместо конкретного клиента.</strong> Добавьте название клиента и пару строк под его
          задачу, так предложение читают до конца.
        </li>
        <li>
          <strong>Ориентировочная цена без пометки.</strong> Если итог может измениться, напишите это в предложении.
        </li>
      </ul>

      <p className="note">
        Источники, проверено {checked}. Гражданский кодекс Республики Казахстан (Общая часть), статьи{' '}
        {CIVIL_CODE.articleOffer} «Оферта» и {CIVIL_CODE.articleAcceptance} «Акцепт»:{' '}
        <a href={`https://adilet.zan.kz/rus/docs/${CIVIL_CODE.docId}`} rel="noopener noreferrer">
          adilet.zan.kz/rus/docs/{CIVIL_CODE.docId}
        </a>
        . Приказ Министра финансов РК от 20 декабря 2012 года № 562 (формы первичных учётных документов):{' '}
        <a href="https://adilet.zan.kz/rus/docs/V1200008265" rel="noopener noreferrer">
          adilet.zan.kz/rus/docs/V1200008265
        </a>
        . Это обзор, а не юридическая, налоговая или бухгалтерская консультация.
      </p>
    </GuideShell>
  )
}

import type { Metadata } from 'next'
import Link from 'next/link'
import GuideShell from '../GuideShell'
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
import { formatRuDate } from '@/lib/seoLaunch'

// Данные, коды и даты проверки лежат в src/lib/schetObrazec.ts вместе со ссылками на акты.
const guide = getGuide('schet-na-oplatu-obrazec') ?? SCHET_GUIDE

export const metadata: Metadata = {
  title: guideMetaTitle(guide.ru.title),
  description: guide.ru.description,
  keywords:
    'счет на оплату образец, счет на оплату рк, шаблон счета на оплату, кбе что это, кбе для ип, код назначения платежа, кнп за товары, кнп за услуги, счет на оплату с ндс 2026',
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
  const ex = schetExample()
  const checked = formatRuDate(SCHET_CHECKED)
  const sectorsShown = ECONOMY_SECTORS.filter(s => [6, 7, 8, 9].includes(s.code))
  return (
    <GuideShell guide={guide} lang="ru">
      <p className="lead">
        Ниже по блокам, что пишут в счёте на оплату и откуда брать коды КБе и КНП. Коды проверены {checked} по Правилам
        Национального Банка № {NBK_CODES_RULES.number}. Заполнить счёт можно в бесплатном{' '}
        <Link href="/tools/schet">генераторе счёта на оплату</Link>, а про частые ошибки, из-за которых счёт не
        оплачивают, читайте в статье <Link href="/guides/kak-vystavit-schet-ip">как выставить счёт на оплату</Link>.
      </p>

      <h2>Что это за документ</h2>
      <ul>
        <li>
          <strong>Формы нет.</strong> Среди 51 формы первичных учётных документов из приказа Министра финансов РК от 20
          декабря 2012 года № 562 счёта на оплату нет. Его составляют в свободной форме.
        </li>
        <li>
          <strong>Задача счёта.</strong> Дать покупателю всё, чтобы заполнить платёжное поручение без звонков: кому
          платить, на какой счёт, с какими кодами и сколько.
        </li>
        <li>
          <strong>Что подтверждает продажу.</strong> Не счёт, а первичные документы: для услуг{' '}
          <Link href="/guides/akt-vypolnennyh-rabot-obrazec">акт выполненных работ</Link>, для товаров{' '}
          <Link href="/guides/nakladnaya-na-otpusk-zapasov-obrazec">накладная З-2</Link>.
        </li>
      </ul>

      <h2>Блок для платёжного поручения</h2>
      <p>
        В казахстанских счетах его обычно ставят сверху под заголовком «Образец платёжного поручения». Покупатель
        переносит эти строки в своё платёжное поручение.
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Строка</th>
              <th>Что писать</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Бенефициар</td>
              <td>Получатель денег: наименование ТОО или ИП так, как в банке, и его БИН (у ИП ИИН).</td>
            </tr>
            <tr>
              <td>ИИК</td>
              <td>Номер вашего банковского счёта в формате IBAN: 20 знаков, начинается с KZ. Берите из выписки или договора с банком.</td>
            </tr>
            <tr>
              <td>Банк бенефициара</td>
              <td>Название банка, в котором открыт счёт.</td>
            </tr>
            <tr>
              <td>БИК</td>
              <td>
                Код банка, например CASPKZKA у Kaspi Bank. Проверить можно в <Link href="/bik">справочнике БИК банков</Link>.
              </td>
            </tr>
            <tr>
              <td>КБе</td>
              <td>Код бенефициара из двух цифр: резидентство и сектор экономики получателя (разбор ниже).</td>
            </tr>
            <tr>
              <td>Код назначения платежа (КНП)</td>
              <td>Три цифры по таблице Нацбанка: за что платят, товары или какая услуга (разбор ниже).</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>КБе: какой код бенефициара указать</h2>
      <ul>
        <li>
          <strong>Из чего он состоит.</strong> По пункту 5 Правил Национального Банка № {NBK_CODES_RULES.number} КБе это
          два символа: признак резидентства бенефициара и сектор экономики бенефициара. Признак резидентства (пункт 6):
          «1» резидент, «2» нерезидент.
        </li>
        <li>
          <strong>ТОО.</strong> Негосударственная нефинансовая организация, сектор 7, у резидента КБе 17.
        </li>
        <li>
          <strong>ИП.</strong> На практике чаще указывают 19 (сектор 9, домашние хозяйства), но часть банков принимает у
          ИП и 17. В самих Правилах сектор ИП не назван, поэтому точный код вашего счёта уточните в банке.
        </li>
        <li>
          <strong>АО и государственные организации.</strong> Код зависит от сектора (финансовые, государственные), его
          не угадывают, а берут у банка.
        </li>
      </ul>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Код сектора</th>
              <th>Сектор по приложению 1 к Правилам</th>
            </tr>
          </thead>
          <tbody>
            {sectorsShown.map(s => (
              <tr key={s.code}>
                <td className="tabular-nums">{s.code}</td>
                <td>{s.ru}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>КНП: какой код назначения платежа указать</h2>
      <p>
        Коды из приложения 2 к Правилам (в редакции постановления от 27 августа 2022 года № {NBK_CODES_RULES.appendix2RevisedBy.number},
        действует с 1 января 2023 года). В счёте код подсказывает покупателю, а в платёжном поручении его окончательно
        ставит тот, кто платит. Частые коды:
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>КНП</th>
              <th>За что</th>
            </tr>
          </thead>
          <tbody>
            {COMMON_KNP.map(k => (
              <tr key={k.code}>
                <td className="tabular-nums">{k.code}</td>
                <td>{k.ru}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        Если в счёте и товары, и услуги, код выбирают по основной части платежа или выставляют два счёта. Старые
        шаблоны иногда содержат коды из прежней таблицы: сверяйте с действующей.
      </p>

      <h2>Остальные строки счёта</h2>
      <ul>
        <li>
          <strong>Номер и дата.</strong> На номер покупатель ссылается в назначении платежа, поэтому номера не
          повторяют.
        </li>
        <li>
          <strong>Поставщик и покупатель.</strong> Наименования, БИН или ИИН, адреса. БИН покупателя стоит проверить заранее
          в <Link href="/tools/kontragent">проверке контрагента</Link>.
        </li>
        <li>
          <strong>Договор.</strong> Номер и дата, если договор есть.
        </li>
        <li>
          <strong>Таблица.</strong> Наименование, количество, единица, цена и сумма по каждой строке, затем итог.
        </li>
        <li>
          <strong>НДС и сумма прописью.</strong> Плательщик НДС пишет под итогом «в том числе НДС {SCHET_VAT_RATE}%»,
          налог выделяется из суммы: сумма × {SCHET_VAT_RATE} / {100 + SCHET_VAT_RATE}. Сумму прописью пишут, чтобы
          исключить споры о цифрах.
        </li>
        <li>
          <strong>Подпись.</strong> Руководитель или ИП. Печать ставят, если она есть.
        </li>
      </ul>

      <h2>Пример заполнения с цифрами</h2>
      <p className="note">
        Это пример на выдуманных данных. Поставщик {SCHET_EXAMPLE_SELLER.name} (ИИН {SCHET_EXAMPLE_SELLER.bin}),
        покупатель {SCHET_EXAMPLE_BUYER.name} (БИН {SCHET_EXAMPLE_BUYER.bin}), счёт № {SCHET_EXAMPLE_NUMBER} от{' '}
        {SCHET_EXAMPLE_DATE}. В блоке для платежа: ИИК {SCHET_EXAMPLE_IIK}, БИК {SCHET_EXAMPLE_BIK}, КБе 19, КНП 710
        (товары).
      </p>
      <div className="guide-table-wrap">
        <table>
          <thead>
            <tr>
              <th>№</th>
              <th>Наименование</th>
              <th>Кол-во</th>
              <th>Ед.</th>
              <th>Цена</th>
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
        Если поставщик плательщик НДС и цены с налогом: «в том числе НДС {SCHET_VAT_RATE}%»{' '}
        {formatTenge(ex.total)} × {SCHET_VAT_RATE} / {100 + SCHET_VAT_RATE} = <strong>{formatTenge(ex.vatTotal)}</strong>, без
        НДС {formatTenge(ex.netTotal)}. Если не плательщик, строку с НДС не пишут.
      </p>

      <h2>Что делает бесплатный инструмент</h2>
      <ul>
        <li>
          <strong>Что делает.</strong> <Link href="/tools/schet">Генератор счёта на оплату</Link> собирает блок для
          платёжного поручения, подставляет БИК из справочника банков, подсказывает КБе по форме собственности (поле
          можно поправить), считает итог и НДС {SCHET_VAT_RATE}%, пишет сумму прописью и выдаёт PDF.
        </li>
        <li>
          <strong>В кабинете.</strong> Счёт уходит клиенту ссылкой или в WhatsApp, его можно оплатить по ссылке через
          Kaspi, а вы видите, что он оплачен.
        </li>
      </ul>

      <h2>Типичные ошибки</h2>
      <ul>
        <li>
          <strong>Старый ИИК или БИК.</strong> После смены банка шаблон надо обновить, иначе платёж вернётся.
        </li>
        <li>
          <strong>КБе «как у всех».</strong> У ТОО и ИП он разный; если сомневаетесь, уточните в банке.
        </li>
        <li>
          <strong>Код назначения из старого шаблона.</strong> Сверяйте с действующей таблицей Нацбанка.
        </li>
        <li>
          <strong>НДС сверху у неплательщика.</strong> Если вы не плательщик НДС, налог не выделяют и не начисляют.
        </li>
        <li>
          <strong>Счёт картинкой.</strong> PDF или ссылка проходят у бухгалтера быстрее фотографии.
        </li>
      </ul>

      <p className="note">
        Источники, проверено {checked}. Правила применения кодов секторов экономики и назначения платежей,
        постановление Правления Национального Банка РК от 31 августа 2016 года № {NBK_CODES_RULES.number}, пункты 5, 6,
        приложения 1 и 2:{' '}
        <a href="https://adilet.zan.kz/rus/docs/V1600014365" rel="noopener noreferrer">
          adilet.zan.kz/rus/docs/V1600014365
        </a>
        . Приказ Министра финансов РК от 20 декабря 2012 года № 562 (формы первичных учётных документов):{' '}
        <a href="https://adilet.zan.kz/rus/docs/V1200008265" rel="noopener noreferrer">
          adilet.zan.kz/rus/docs/V1200008265
        </a>
        . Это обзор, а не налоговая или бухгалтерская консультация.
      </p>
    </GuideShell>
  )
}

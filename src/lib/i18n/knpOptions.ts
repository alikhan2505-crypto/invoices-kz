// Список кодов назначения платежа (КНП) для нового счёта: кабинет (/create) и
// бесплатный инструмент /tools/schet. Отдельный маленький файл, чтобы инструмент не
// тянул словарь кабинета. Коды совпадают с KNP_CHOICES (invoiceTax.ts, тест сверяет),
// названия сокращены по приложению 2 к Правилам НБ РК № 203 (сверка 28.12.2026).
// 849 и 119 убраны по решению основателя 28.12.2026.
// kk вычитан основателем 28.12.2026.

export interface KnpOption { value: string; label: string }

export const KNP_OPTIONS: Record<'ru' | 'kk' | 'en', KnpOption[]> = {
  ru: [
    { value: '710', label: '710 — Платежи за товары' },
    { value: '821', label: '821 — Строительные услуги' },
    { value: '822', label: '822 — Ремонт и техническое обслуживание' },
    { value: '851', label: '851 — Компьютерные услуги' },
    { value: '852', label: '852 — Услуги связи' },
    { value: '854', label: '854 — Юридические услуги' },
    { value: '855', label: '855 — Лизинг (текущая аренда)' },
    { value: '858', label: '858 — Реклама и изучение рынка' },
    { value: '859', label: '859 — Профессиональные, научные и технические услуги' },
    { value: '861', label: '861 — Образовательные услуги' },
    { value: '862', label: '862 — Медицинские услуги' },
    { value: '869', label: '869 — Культура и отдых (в том числе салоны красоты)' },
    { value: '872', label: '872 — Проживание и питание' },
    { value: '890', label: '890 — Прочие услуги' },
  ],
  kk: [
    { value: '710', label: '710 — Тауарлар үшін төлемдер' },
    { value: '821', label: '821 — Құрылыс қызметтері үшін төлемдер' },
    { value: '822', label: '822 — Тауарларды жөндеу және техникалық қызмет көрсету қызметтері үшін төлемдер' },
    { value: '851', label: '851 — Компьютерлік қызметтер' },
    { value: '852', label: '852 — Байланыс қызметтері' },
    { value: '854', label: '854 — Заң қызметтері' },
    { value: '855', label: '855 — Лизинг бойынша төлемдер (ағымдағы жалдау)' },
    { value: '858', label: '858 — Жарнама және нарық конъюнктурасын зерттеу саласындағы қызметтер үшін төлемдер' },
    { value: '859', label: '859 — Кәсіби, ғылыми және техникалық қызметтер үшін төлемдер' },
    { value: '861', label: '861 — Білім беру қызметтері' },
    { value: '862', label: '862 — Медициналық қызметтер' },
    { value: '869', label: '869 — Мәдениет және демалыс саласындағы қызметтер үшін төлемдер (сұлулық салондары да)' },
    { value: '872', label: '872 — Тұру және тамақтану қызметтері үшін төлемдер' },
    { value: '890', label: '890 — 8-бөлім бойынша өзге төлемдер (қызметтер)' },
  ],
  en: [
    { value: '710', label: '710 — Payment for goods' },
    { value: '821', label: '821 — Construction services' },
    { value: '822', label: '822 — Repair and maintenance' },
    { value: '851', label: '851 — Computer services' },
    { value: '852', label: '852 — Telecommunication services' },
    { value: '854', label: '854 — Legal services' },
    { value: '855', label: '855 — Leasing (operating lease)' },
    { value: '858', label: '858 — Advertising and market research' },
    { value: '859', label: '859 — Professional, scientific and technical services' },
    { value: '861', label: '861 — Education services' },
    { value: '862', label: '862 — Medical services' },
    { value: '869', label: '869 — Culture and recreation (including beauty salons)' },
    { value: '872', label: '872 — Accommodation and food' },
    { value: '890', label: '890 — Other services' },
  ],
}

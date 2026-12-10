// Знаки платёжных систем рядом с условиями оплаты (требование платёжной организации к сайту
// продавца). Белая плашка нужна на тёмных поверхностях: знаки Visa и Mastercard рисуются
// только на светлом фоне. Цвета знаков фиксированы брендами и в токены темы не входят.
export default function PaymentMarks({ className = '', label }: { className?: string; label?: string }) {
  return (
    <div className={`inline-flex items-center gap-2 ${className}`} role="group" aria-label={label ?? 'Visa, Mastercard'}>
      <span className="inline-flex h-8 w-14 items-center justify-center rounded-md bg-white ring-1 ring-black/15" role="img" aria-label="Visa">
        <svg width="40" height="14" viewBox="0 0 40 14" aria-hidden="true">
          <text x="20" y="12" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="15" fontWeight="900" fontStyle="italic" fill="#1A1F71">VISA</text>
        </svg>
      </span>
      <span className="inline-flex h-8 w-14 items-center justify-center rounded-md bg-white ring-1 ring-black/15" role="img" aria-label="Mastercard">
        <svg width="30" height="19" viewBox="0 0 30 19" aria-hidden="true">
          <circle cx="10.5" cy="9.5" r="9" fill="#EB001B" />
          <circle cx="19.5" cy="9.5" r="9" fill="#F79E1B" />
          <path d="M15 2.4a9 9 0 0 1 0 14.2 9 9 0 0 1 0-14.2Z" fill="#FF5F00" />
        </svg>
      </span>
    </div>
  )
}

'use client'
import type { AiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import { WarnIcon } from '@/components/aiAgent/ChannelCards'

// Кошелёк на шагах «Проверка» и «Запуск»: баланс, на сколько ответов хватит и
// «Пополнить». null: баланс ещё не загрузился (цифру не выдумываем).
export default function WalletBlock({ s, balance, price, onTopUp, step }: {
  s: AiAgentSetupDict
  balance: number | null
  price: number
  onTopUp: () => void
  step: 'test' | 'launch'
}) {
  const low = balance !== null && balance < price
  const money = balance === null ? '···' : balance.toLocaleString('ru-KZ')
  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-sm min-w-0 flex-1 basis-48" style={{ color: 'var(--nav-text-secondary)' }}>
          {s.balanceLabel}{' '}
          <b className="tabular-nums" style={{ color: low ? 'var(--nav-critical)' : 'var(--nav-text-primary)' }}>{money}{balance === null ? '' : ' ₸'}</b>
          {balance !== null && !low && `, ${s.balanceEnough(Math.floor(balance / price))}`}
          {step === 'test' && !low && <span className="block" style={{ color: 'var(--nav-text-muted)' }}>{s.replyPrice(price)}</span>}
        </div>
        <button type="button" onClick={onTopUp} className="min-h-11 text-sm font-semibold nav-glass rounded-lg px-4" style={{ color: 'var(--nav-accent)' }}>{s.topUp}</button>
      </div>
      {low && (
        <div role="alert" className="rounded-xl px-3.5 py-2.5 mt-2 text-sm flex items-start gap-2"
          style={{
            // Мягкая красная подложка + текст токеном (B5): белый на
            // --nav-critical в тёмной теме не проходил по контрасту.
            background: 'color-mix(in srgb, var(--nav-critical) 12%, transparent)',
            border: '1px solid color-mix(in srgb, var(--nav-critical) 35%, transparent)',
            color: 'var(--nav-text-primary)',
          }}>
          <span className="mt-0.5" style={{ color: 'var(--nav-critical)' }}><WarnIcon /></span>
          <span>{step === 'test' ? `${s.testEmptyWallet(money, price)} ${s.testEmptyWalletHint}` : s.lowBalance}</span>
        </div>
      )}
    </div>
  )
}

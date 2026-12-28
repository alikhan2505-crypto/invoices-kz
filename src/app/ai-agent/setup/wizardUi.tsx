// Общие мелочи шагов мастера /ai-agent/setup: классы кнопок и полей, значок.

export const INPUT_CLS = 'w-full min-h-11 rounded-lg px-3 py-2 text-sm outline-none transition-colors border border-[color:var(--nav-border)] focus:border-[color:var(--nav-accent)] focus:ring-2 focus:ring-[color:var(--nav-accent-track)]'
export const PRIMARY_BTN = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-5 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 disabled:opacity-50 disabled:hover:translate-y-0 disabled:cursor-not-allowed'
export const PRIMARY_STYLE = { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)', boxShadow: '0 10px 24px -10px var(--nav-accent)' }
export const SECONDARY_BTN = 'inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2.5 text-sm font-medium nav-glass disabled:opacity-50'
export const LINK_CLS = 'inline-flex min-h-11 items-center text-sm font-semibold underline-offset-2 hover:underline'

export function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden="true">
      <path d="m5 12 5 5L20 7" />
    </svg>
  )
}

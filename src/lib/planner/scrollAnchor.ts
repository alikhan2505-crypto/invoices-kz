// Новая заявка встаёт вверху списка. Chrome сам держит прокрученную страницу на месте (overflow-anchor), а
// Safari может этого не уметь: то, что человек читает, уехало бы вниз. Вызывать до обновления; вернувшаяся
// функция вызывается после отрисовки. Вверху страницы (прокрутки нет) ничего не делает.
export const SCROLL_ANCHOR_SELECTOR = '[data-scroll-anchor]'

export function holdScroll(root: ParentNode | null): () => void {
  if (!root || window.scrollY <= 0 || CSS.supports('overflow-anchor', 'auto')) return () => {}
  const visible = [...root.querySelectorAll(SCROLL_ANCHOR_SELECTOR)]
    .map(el => ({ el, rect: el.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > 0)
  return () => {
    // Первый видимый блок мог исчезнуть (заявку обработали с другого устройства): берём следующий.
    const anchor = visible.find(({ el }) => el.isConnected)
    if (!anchor) return
    const shift = anchor.el.getBoundingClientRect().top - anchor.rect.top
    if (Math.abs(shift) >= 1) window.scrollBy(0, shift)
  }
}

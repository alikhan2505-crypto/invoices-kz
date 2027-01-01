// Safari на iPhone при касании поля сам увеличивает страницу, если шрифт поля на экране меньше 16 pt. Правило
// «поля 16 px» в globals.css спасает только при масштабе 100%: при 75% для сайта поле снова меньше, и после
// входа кабинет открывался увеличенным и обрезанным (№ 68, 01.01.2027). maximum-scale=1 это отключает, а
// щипок на iOS с 10-й версии всё равно работает. На Android и компьютере щипок бы пропал, там не ставим.
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  // iPadOS и «Запрос настольного сайта» на iPhone представляются Mac; у настоящего Mac тача нет.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/**
 * Держит maximum-scale=1 в meta viewport, который ставит Next. Сам meta не создаём и не удаляем: им владеет
 * React и при переходе может заменить его новым, поэтому следим за head. Возвращает отписку.
 */
export function keepIosViewport(doc: Document): () => void {
  const apply = () => {
    for (const meta of doc.head.querySelectorAll('meta[name="viewport"]')) {
      const content = meta.getAttribute('content') ?? ''
      if (!content.includes('maximum-scale')) meta.setAttribute('content', `${content}, maximum-scale=1`)
    }
  }
  apply()
  const observer = new MutationObserver(apply)
  observer.observe(doc.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] })
  return () => observer.disconnect()
}

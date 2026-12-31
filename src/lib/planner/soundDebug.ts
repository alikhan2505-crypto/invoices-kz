// Служебная строка для проверки звука на живом телефоне: /planner/<салон>?sound=debug (сбои 31.12 на iPhone).
// Только на экране: на сервер ничего не уходит. Без параметра не делает ничего.

const LINES = 12

export function soundDebug(getContext: () => AudioContext | null): { log: (event: string) => void; stop: () => void } {
  if (new URLSearchParams(location.search).get('sound') !== 'debug') return { log() {}, stop() {} }
  const events: string[] = []
  const box = document.createElement('div')
  box.id = 'planner-sound-debug'
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;max-width:100vw;padding:4px 6px;background:rgba(0,0,0,.8);'
    + 'color:#fff;font:10px/1.35 monospace;white-space:pre-wrap;overflow-wrap:anywhere'
  box.style.pointerEvents = 'none'
  document.body.appendChild(box)

  const now = () => new Date().toTimeString().slice(0, 8)
  const status = () => {
    const context = getContext()
    return context ? `${context.state} ${context.currentTime.toFixed(1)}` : 'нет контекста'
  }
  function draw() {
    box.textContent = [`${now()} ${status()} ${document.visibilityState}`, ...events].join('\n')
  }
  const timer = setInterval(draw, 1_000)
  draw()

  return {
    log(event) {
      events.unshift(`${now()} ${event} [${status()}]`)
      events.length = Math.min(events.length, LINES)
      draw()
    },
    stop() {
      clearInterval(timer)
      box.remove()
    },
  }
}

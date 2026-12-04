'use client'

// Скрипт, который исполняется до первой отрисовки при полной загрузке страницы. Помощник из
// гайда Next «preventing-flash-before-hydration» (раздел «Extracting a reusable component»).
// Клиентский компонент обязателен: в серверном проверка typeof window при мягкой навигации
// всегда даёт 'text/javascript', и React в браузере создаёт скрипт, который не исполняется.
// При мягкой навигации он текстовый и ничего не делает, атрибут ставит ProductShell.
export default function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

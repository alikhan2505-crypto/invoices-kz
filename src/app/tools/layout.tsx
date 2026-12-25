import type { ReactNode } from 'react'
import { ToolsNewYearStrip } from '@/components/seasonal/NewYear'
import { serverNewYearPhase } from '@/lib/seasonal/newYear'

// Общая обёртка /tools. Сейчас добавляет только новогоднюю строку сверху
// (решение основателя 25.12.2026, само выключается 8 января); без неё
// страницы инструментов отрисовываются ровно как раньше.
export default function ToolsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ToolsNewYearStrip initial={serverNewYearPhase(new Date())} />
      {children}
    </>
  )
}

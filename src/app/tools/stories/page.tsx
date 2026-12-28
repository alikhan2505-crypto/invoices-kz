import type { Metadata } from 'next'
import { storiesMetadata } from '@/lib/stories'
import StoriesView from './StoriesView'

// Раздел «Финансовые истории» (ru). Ролики и тексты: src/lib/stories.ts,
// новый ролик добавляется там одной записью.
export const metadata: Metadata = storiesMetadata('ru')

export default function Page() {
  return <StoriesView lang="ru" />
}

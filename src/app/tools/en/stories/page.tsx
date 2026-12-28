import type { Metadata } from 'next'
import { storiesMetadata } from '@/lib/stories'
import StoriesView from '../../stories/StoriesView'

// Раздел «Финансовые истории» (en). Ролики и тексты: src/lib/stories.ts,
// новый ролик добавляется там одной записью.
export const metadata: Metadata = storiesMetadata('en')

export default function Page() {
  return <StoriesView lang="en" />
}

import type { Metadata } from 'next'
import { storiesMetadata } from '@/lib/stories'
import StoriesView from '../../stories/StoriesView'

// Раздел «Финансовые истории» (kk). Ролики и тексты: src/lib/stories.ts,
// новый ролик добавляется там одной записью.
export const metadata: Metadata = storiesMetadata('kk')

export default function Page() {
  return <StoriesView lang="kk" />
}

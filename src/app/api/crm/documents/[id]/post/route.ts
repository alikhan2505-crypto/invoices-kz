import { NextRequest, NextResponse } from 'next/server'
import { UUID_RE, requireCrmUser } from '@/lib/crm/server/auth'
import { runPost } from '@/lib/crm/server/postDocument'

const HASH_RE = /^[0-9a-f]{64}$/

// Проведение документа CRM. Проводки сервер считает сам по данным базы; clientHash нужен только
// чтобы показать человеку, совпало ли проведённое с тем, что он видел в панели.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireCrmUser(req)
  if (auth instanceof NextResponse) return auth

  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

  const body = await req.json().catch(() => null)
  const expectedVersion = body?.expectedVersion
  const clientHash = body?.clientHash ?? null
  if (
    !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
    (clientHash !== null && (typeof clientHash !== 'string' || !HASH_RE.test(clientHash)))
  ) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  }

  try {
    const r = await runPost({ admin: auth.admin }, { docId: id, userId: auth.user.id, expectedVersion, clientHash })
    return NextResponse.json(r.body, { status: r.status })
  } catch (e) {
    console.error('api/crm post failed for document', id, ':', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}

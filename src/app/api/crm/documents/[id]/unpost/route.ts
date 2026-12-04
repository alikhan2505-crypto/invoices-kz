import { NextRequest, NextResponse } from 'next/server'
import { UUID_RE, requireCrmUser } from '@/lib/crm/server/auth'
import { runUnpost } from '@/lib/crm/server/postDocument'

// Отмена проведения документа CRM: движения удаляются, документ снова черновик.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireCrmUser(req)
  if (auth instanceof NextResponse) return auth

  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

  const body = await req.json().catch(() => null)
  const expectedVersion = body?.expectedVersion
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  }

  try {
    const r = await runUnpost({ admin: auth.admin }, { docId: id, userId: auth.user.id, expectedVersion })
    return NextResponse.json(r.body, { status: r.status })
  } catch (e) {
    console.error('api/crm unpost failed for document', id, ':', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}

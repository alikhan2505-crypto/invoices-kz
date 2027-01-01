import { describe, it, expect, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FakeDb } from './fakeDb.test-util'
import { createSalon, findOwnSalon, findOwnSalonBySlug, updateSalon } from './service'
import type { SalonData } from '@/lib/salonSites/types'

const salon: SalonData = { name: 'Kuralova Beauty', city: 'Шымкент', address: '', phone: '+77001112233', services: [{ name: 'Маникюр', price: '8000' }] }
let fake: FakeDb
let db: SupabaseClient

beforeEach(() => {
  fake = new FakeDb()
  db = fake as unknown as SupabaseClient
})

describe('createSalon', () => {
  it('creates a draft salon owned and created by the user, pattern classic', async () => {
    const r = await createSalon(db, 'u1', { slug: 'kuralova-beauty', slugFromUser: false, salon })
    expect(r).toEqual({ ok: true, site: { id: 'id-1', slug: 'kuralova-beauty' } })
    expect(fake.tables.salon_sites[0]).toMatchObject({
      slug: 'kuralova-beauty', pattern: 'classic', status: 'draft', created_by: 'u1', owner_profile_id: 'u1', salon,
    })
  })

  it('a second salon for the same account: already_has_salon', async () => {
    await createSalon(db, 'u1', { slug: 'first', slugFromUser: false, salon })
    expect(await createSalon(db, 'u1', { slug: 'second', slugFromUser: false, salon })).toEqual({ ok: false, error: 'already_has_salon' })
    expect(fake.tables.salon_sites).toHaveLength(1)
  })

  it('auto address taken by another salon: tries base-2', async () => {
    await createSalon(db, 'other', { slug: 'kuralova', slugFromUser: false, salon })
    const r = await createSalon(db, 'u1', { slug: 'kuralova', slugFromUser: false, salon })
    expect(r).toEqual({ ok: true, site: { id: 'id-2', slug: 'kuralova-2' } })
  })

  it('address typed by the user and taken: slug_taken, no suffix', async () => {
    await createSalon(db, 'other', { slug: 'kuralova', slugFromUser: false, salon })
    expect(await createSalon(db, 'u1', { slug: 'kuralova', slugFromUser: true, salon })).toEqual({ ok: false, error: 'slug_taken' })
  })

  it('two parallel submits of one account: exactly one salon survives', async () => {
    const [a, b] = await Promise.all([
      createSalon(db, 'u1', { slug: 'one', slugFromUser: false, salon }),
      createSalon(db, 'u1', { slug: 'two', slugFromUser: false, salon }),
    ])
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1)
    expect([a, b].some((r) => !r.ok && r.error === 'already_has_salon')).toBe(true)
    expect(fake.tables.salon_sites).toHaveLength(1)
  })
})

describe('findOwnSalon / findOwnSalonBySlug', () => {
  it('finds only the salon owned by the user', async () => {
    await createSalon(db, 'u1', { slug: 'mine', slugFromUser: false, salon })
    await createSalon(db, 'u2', { slug: 'theirs', slugFromUser: false, salon })
    expect((await findOwnSalon(db, 'u1'))?.slug).toBe('mine')
    expect(await findOwnSalonBySlug(db, 'u1', 'theirs')).toBeNull()
    expect(await findOwnSalonBySlug(db, 'u1', 'mine')).toEqual({ id: 'id-1', slug: 'mine' })
    expect(await findOwnSalon(db, 'nobody')).toBeNull()
  })
})

describe('updateSalon', () => {
  it('updates wizard fields and keeps site-only fields (address, reviews)', async () => {
    await createSalon(db, 'u1', { slug: 'mine', slugFromUser: false, salon })
    fake.tables.salon_sites[0].salon = { ...salon, address: 'Абая 1', reviews: ['Отлично'] }
    const ok = await updateSalon(db, 'u1', { ...salon, name: 'Новое имя', address: '' })
    expect(ok).toBe(true)
    expect(fake.tables.salon_sites[0].salon).toMatchObject({ name: 'Новое имя', address: 'Абая 1', reviews: ['Отлично'] })
    expect(fake.tables.salon_sites[0].slug).toBe('mine')
  })

  it('перерыв: новый сохраняется, не присланный остаётся прежним, остальные поля целы', async () => {
    await createSalon(db, 'u1', { slug: 'mine', slugFromUser: false, salon })
    fake.tables.salon_sites[0].salon = { ...salon, address: 'Абая 1', breakMinutes: 20 }
    await updateSalon(db, 'u1', salon)
    expect(fake.tables.salon_sites[0].salon).toMatchObject({ address: 'Абая 1', breakMinutes: 20 })
    await updateSalon(db, 'u1', { ...salon, breakMinutes: 0 })
    expect(fake.tables.salon_sites[0].salon).toMatchObject({ address: 'Абая 1', breakMinutes: 0 })
  })

  it('no salon: false', async () => {
    expect(await updateSalon(db, 'u1', salon)).toBe(false)
  })
})

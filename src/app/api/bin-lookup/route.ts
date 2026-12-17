import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { isValidBin, normalizeBin } from '@/lib/binLookup'
import { performBinLookup } from '@/lib/binLookupServer'
import { publicRehabilitation } from '@/lib/kgdRehabilitation'
import { claimBinLookupSlots, claimSignedRegistrySlot } from '@/lib/binLookupLimits'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)
const supabaseAuth = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

// Looks a counterparty up by БИН across both state registers. Вся механика
// (кэш, egov, КГД, НДС, риски) — в src/lib/binLookupServer.ts, общая с
// публичным /api/tools/kontragent.
//
// The browser never sees either credential -- the egov agreement forbids
// passing its key to anyone, and the КГД token is issued to one account by
// hand -- so the browser asks us and we ask them.
//
// Signed-in users only. Not because the data is private (both registers are
// public) but because an open proxy would spend our 40 requests a minute.
// (Публичный собрат на /api/tools/kontragent открыт, но ограничен 3 проверками
// на IP в день и общим дневным предохранителем.)
//
// Регистрация бесплатная, поэтому «только вошедшим» не защита от бота с временной
// почтой (аудит 14.11.2026): у каждого аккаунта свой потолок. В обычной работе
// счёт на один-два десятка БИН в час (реквизиты профиля, клиент, повторный запрос
// ?extras=1) далеко от потолка.
// Потолки и подсчёт слотов: src/lib/binLookupLimits.ts (один БИН стоит один слот).

export async function GET(req: NextRequest) {
  const accessToken = req.headers.get('authorization')?.replace('Bearer ', '')
  const { data: { user } } = accessToken
    ? await supabaseAuth.auth.getUser(accessToken)
    : { data: { user: null } }
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bin = normalizeBin(req.nextUrl.searchParams.get('bin'))
  if (!isValidBin(bin)) {
    return NextResponse.json({ error: 'БИН должен состоять из 12 цифр' }, { status: 400 })
  }

  // Потолок на аккаунт, атомарно (compare-and-swap, пачка параллельных запросов не
  // проскакивает). Счётчик не читается: пропускаем, чтобы авто-подстановка у платящих
  // не ломалась из-за сбоя базы; брать с него больше нечего, реестры и так стоят
  // за общим кэшем.
  // Риски, налоговый режим и реестр должников Минюста (до ~9 с на повторах)
  // отдаём только тому, кто их показывает: /create просит их отдельным вторым
  // запросом (?extras=1) уже после подстановки названия. Реквизиты профиля и
  // первый запрос /create идут без них и не ждут Минюст. Этот второй запрос идёт
  // в свои часовой и суточный потолки, чтобы один БИН не стоил два слота основного.
  const extras = req.nextUrl.searchParams.get('extras') === '1'
  if ((await claimBinLookupSlots(supabase, user.id, extras)) === 'limit') {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  }
  // Общий суточный потолок всех вошедших (15.12.2026): пачка бесплатных аккаунтов не
  // выжигает квоту реестров. Сбой счётчика и здесь пропускаем (см. выше).
  if ((await claimSignedRegistrySlot(supabase)) === 'busy') {
    return NextResponse.json({ error: 'busy' }, { status: 429 })
  }
  const result = await performBinLookup(supabase, bin, { extras })
  if (!result.found) return NextResponse.json({ found: false })
  // Реабилитация отдаётся только в виде проверенного среза (state/since/region);
  // undefined (фича спит) не попадает в JSON вовсе.
  return NextResponse.json({
    found: true,
    company: { ...result.company, rehabilitation: publicRehabilitation(result.company.rehabilitation) },
  })
}

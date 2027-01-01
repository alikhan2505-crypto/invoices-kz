// Вход по QR получает только тот экран, который этот QR запросил (01.01.2027).
//
// Код в QR видит каждый, кто смотрит на экран салона: по одному коду посетитель мог забрать вход владельца
// раньше самого экрана. Поэтому login/init ставит браузеру короткую куку с подписью этого кода, а
// login/status отдаёт вход только вместе с ней. В базе ничего не хранится.
import crypto from 'crypto'
import type { NextRequest, NextResponse } from 'next/server'

const SECURE = process.env.NODE_ENV === 'production'

// Имя своё у каждого кода: вторая вкладка и обновлённый QR не затирают куку друг друга. Префикс __Secure-, а
// не __Host-: тот требует path=/, а этой куке незачем уходить куда-то кроме опроса статуса.
const cookieName = (code: string) => `${SECURE ? '__Secure-' : ''}planner_login_${code.slice(0, 16)}`

// Ключ тот же, что у куки планировщика, но с меткой назначения: двоеточий в base64url нет, поэтому ни одна
// из двух подписей не подойдёт на место другой.
function signature(code: string): Buffer {
  const key = process.env.PLANNER_SESSION_SECRET
  if (!key) throw new Error('PLANNER_SESSION_SECRET is not configured')
  return crypto.createHmac('sha256', key).update(`planner-login-screen:${code}`).digest()
}

export function bindLoginScreen(res: NextResponse, code: string, maxAgeSeconds: number): void {
  res.cookies.set(cookieName(code), signature(code).toString('base64url'), {
    httpOnly: true,
    secure: SECURE,
    sameSite: 'lax',
    path: '/api/planner/login/status',
    maxAge: maxAgeSeconds,
  })
}

export function isLoginScreen(req: NextRequest, code: string): boolean {
  const given = Buffer.from(req.cookies.get(cookieName(code))?.value ?? '', 'base64url')
  const expected = signature(code)
  return given.length === expected.length && crypto.timingSafeEqual(given, expected)
}

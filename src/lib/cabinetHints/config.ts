// Подсказки в кабинете (спека docs/superpowers/specs/2026-12-21-cabinet-hints-design.md).
//
// Админ-гейт (правило основателя: новое видит только админ, пока он сам не посмотрит
// и не скажет «снимай гейт»). true: GET /api/cabinet-hints отдаёт подсказку только
// is_admin, события остальных не пишутся. Открыть всем = поменять на false ЗДЕСЬ,
// больше нигде. Тот же приём, что BIN_WATCH_ADMIN_ONLY в src/lib/binWatch/config.ts.
// Открыто всем 25.12.2026 по слову основателя «снимай гейт».
export const CABINET_HINTS_ADMIN_ONLY = false

export function cabinetHintsOpenFor(isAdmin: boolean): boolean {
  return CABINET_HINTS_ADMIN_ONLY ? isAdmin : true
}

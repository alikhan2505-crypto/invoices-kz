// Выключатель Г1 (карточка повторному гостю, afterDocRepeat.ts) отдельным файлом без
// зависимостей: его читает и серверный маршрут /api/tools/repeat-visitor, которому нельзя
// тянуть клиентские хуки из docQuota.ts. Включает только слово основателя.
export const AFTER_DOC_REPEAT_ON = false

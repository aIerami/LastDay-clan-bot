// Пока впишем заглушку. Потом заменим на твой реальный ID.
export const ADMIN_USER_ID = 1648223044;

export function isAdmin(userId) {
  return Number(userId) === Number(ADMIN_USER_ID);
}
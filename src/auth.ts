// Проверка initData из Telegram Mini App.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export interface InitUser { id: number; username?: string; first_name?: string; last_name?: string }

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export const INIT_DATA_MAX_AGE_S = 24 * 3600;

export async function validateInitData(initData: string, botToken: string, nowS = Math.floor(Date.now() / 1000)): Promise<InitUser | null> {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const sig = hex(await hmac(secret, check));
  if (!safeEqual(sig, hash)) return null;
  const authDate = Number(params.get('auth_date'));
  if (!authDate || nowS - authDate > INIT_DATA_MAX_AGE_S || authDate - nowS > 300) return null; // устаревшие данные = повторная отправка
  try {
    const u = JSON.parse(params.get('user') ?? '') as InitUser;
    return typeof u.id === 'number' ? u : null;
  } catch { return null; }
}

export const parseAdminIds = (raw: string | undefined): number[] =>
  (raw ?? '').split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n) && n !== 0);

export async function validateInitData(initDataStr, botToken) {
  if (!initDataStr || !botToken) return null;

  const params = new URLSearchParams(initDataStr);
  const hash = params.get('hash');
  if (!hash) return null;

  params.delete('hash');

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const encoder = new TextEncoder();

  const secretKey = await crypto.subtle.importKey(
    'raw', encoder.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const botTokenKey = await crypto.subtle.sign(
    'HMAC', secretKey, encoder.encode(botToken)
  );

  const finalKey = await crypto.subtle.importKey(
    'raw', botTokenKey,
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC', finalKey, encoder.encode(dataCheckString)
  );

  const signatureHex = Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  if (signatureHex !== hash) return null;

  const userJson = params.get('user');
  if (!userJson) return null;

  try {
    return { user: JSON.parse(userJson), params };
  } catch {
    return null;
  }
}
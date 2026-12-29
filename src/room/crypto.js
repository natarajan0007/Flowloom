// Everything a room needs comes from the link secret and the optional passcode.
// The server only ever sees the room ID, an access token and ciphertext.
const text = new TextEncoder();

export const toBase64 = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
export const fromBase64 = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const urlSafe = (bytes) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const newRoom = (passcode) => ({
  id: urlSafe(crypto.getRandomValues(new Uint8Array(9))),
  secret: urlSafe(crypto.getRandomValues(new Uint8Array(16))),
  locked: Boolean(passcode),
});

export const roomLink = (server, { id, secret, locked }) => `${server.replace(/\/+$/, '')}/#room=${id}.${secret}${locked ? '.p' : ''}`;

export function parseLink(hash) {
  const match = /^#room=([\w-]{12})\.([\w-]{22})(\.p)?$/.exec(hash);
  return match && { id: match[1], secret: match[2], locked: Boolean(match[3]) };
}

export async function deriveKeys({ id, secret }, passcode = '') {
  const base = await crypto.subtle.importKey('raw', text.encode(`${secret}\0${passcode}`), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(`nodeloom:${id}`), iterations: 310000 }, base, 512));
  return {
    key: await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']),
    token: urlSafe(bits.slice(32)),
  };
}

// The kind is authenticated, so the server cannot pass one message off as another.
export async function seal(key, kind, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: text.encode(kind) }, key, bytes));
  const out = new Uint8Array(12 + body.length);
  out.set(iv);
  out.set(body, 12);
  return toBase64(out);
}

export async function open(key, kind, value) {
  const bytes = fromBase64(value);
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: text.encode(kind) }, key, bytes.subarray(12)));
}

// Time-based codes, as in authenticator apps (RFC 6238, SHA-1, 30 seconds, 6 digits).
import { createHmac, timingSafeEqual } from 'node:crypto';

export const STEP = 30;

export function hotp(secret, counter, digits = 6) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', secret).update(message).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

export const stepAt = (now = Date.now()) => Math.floor(now / 1000 / STEP);
export const totp = (secret, now = Date.now()) => hotp(secret, stepAt(now));

// Returns the step the code belongs to, allowing one step of clock drift, or null.
export function check(secret, code, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const given = Buffer.from(code);
  const current = stepAt(now);
  for (const step of [current, current - 1, current + 1]) {
    if (timingSafeEqual(Buffer.from(hotp(secret, step)), given)) return step;
  }
  return null;
}

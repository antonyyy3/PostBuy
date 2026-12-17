import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);

export async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(value, salt, 64);
  return `scrypt$${salt}$${key.toString('hex')}`;
}

export async function validPassword(value, hash) {
  const parts = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(hash ?? '');
  const key = await deriveKey(value, parts?.[1] ?? '00000000000000000000000000000000', 64);
  return Boolean(parts && timingSafeEqual(key, Buffer.from(parts[2], 'hex')));
}

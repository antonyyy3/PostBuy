import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function databasePath({ demo = false } = {}) {
  const override = process.env[demo ? 'POSTBUY_DEMO_DB' : 'POSTBUY_DB'];
  if (override === ':memory:') return override;
  const filename = demo ? 'demo.sqlite' : 'postbuy.sqlite';
  const path = override ? resolve(override) : fileURLToPath(new URL(`../data/${filename}`, import.meta.url));
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

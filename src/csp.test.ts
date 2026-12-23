import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const policy = /Header always set Content-Security-Policy-Report-Only "([^"]+)"/.exec(read('public/.htaccess'))![1];

it('the policy knows the inline theme script (a changed script needs a new hash in public/.htaccess)', () => {
  const inline = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  expect(inline).toHaveLength(1);
  expect(policy).toContain(`'sha256-${createHash('sha256').update(inline[0]).digest('base64')}'`);
});

it('the policy allows the sync server the app is built for', () => {
  const api = /^VITE_API_BASE=(\S+)/m.exec(read('.env.production'))![1];
  expect(/connect-src ([^;]+)/.exec(policy)![1].split(' ')).toContain(api);
});

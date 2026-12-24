import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { PasswordService } = require('../dist/auth/password.service.js');

it('uses Argon2id with independent salts and verifies passwords', async () => {
  const passwords = new PasswordService();
  await passwords.onModuleInit();
  const first = await passwords.hash('test-password-2026');
  const second = await passwords.hash('test-password-2026');
  expect(first).toMatch(/^\$argon2id\$/);
  expect(first).not.toBe(second);
  expect(await passwords.verify(first, 'test-password-2026')).toBe(true);
  expect(await passwords.verify(first, 'wrong-password')).toBe(false);
  expect(await passwords.verify(undefined, 'wrong-password')).toBe(false);
});

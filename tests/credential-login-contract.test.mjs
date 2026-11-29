import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('credential login reads Windows Credential Manager without logging secrets', async () => {
  const [reader, login] = await Promise.all([
    readFile(new URL('../src/security/windows-credential.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/browser/login.ts', import.meta.url), 'utf8'),
  ]);
  assert.match(reader, /readWindowsCredential/);
  assert.match(reader, /read-windows-credential\.ps1/);
  assert.match(login, /loginWithStoredCredentials/);
  assert.match(login, /请输入邮箱/);
  assert.match(login, /密码/);
  assert.doesNotMatch(login, /console\.log\([^)]*password/i);
});

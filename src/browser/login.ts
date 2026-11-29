import type { Page } from 'playwright';
import { readWindowsCredential } from '../security/windows-credential.js';
import { classifyPlatformUrl, waitForAutoLogin } from './qianchuan-driver.js';

export async function loginWithStoredCredentials(input: {
  page: Page;
  usernameCredentialKey: string;
  passwordCredentialKey: string;
  acceptTerms: boolean;
}): Promise<boolean> {
  if (classifyPlatformUrl(input.page.url()) !== 'engine_login') return true;
  const [username, password] = await Promise.all([
    readWindowsCredential(input.usernameCredentialKey),
    readWindowsCredential(input.passwordCredentialKey),
  ]);
  const emailTab = input.page.getByText('邮箱登录', { exact: true }).first();
  if (await emailTab.isVisible().catch(() => false)) await emailTab.click();
  const emailBox = input.page.getByRole('textbox', { name: '请输入邮箱' }).or(input.page.locator('input[placeholder*="邮箱"]')).first();
  const passwordBox = input.page.getByRole('textbox', { name: '密码' }).or(input.page.locator('input[type="password"]')).first();
  await emailBox.fill(username.secret);
  await passwordBox.fill(password.secret);
  if (!input.acceptTerms) return false;
  const agreement = input.page.locator('div').filter({ hasText: /我已阅读并同意.*平台服务协议/ }).first();
  await agreement.click().catch(() => undefined);
  await input.page.getByRole('button', { name: /^登录$/ }).click().catch(() => undefined);
  return waitForAutoLogin(input.page, 15_000);
}

import { expect, test } from '@playwright/test';
import { createTestAccount, loginToken, registerUser } from './helpers/api';

test('member resumes the selected conversation, switches and deletes it', async ({ page, request }) => {
  const account = createTestAccount('history');
  await registerUser(request, account);
  const token = await loginToken(request, account);
  await page.goto('/');
  await page.evaluate(value => localStorage.setItem('token', value), token);
  await page.goto('/ChatPage');
  const send = async (question: string) => {
    const saved = page.waitForResponse(res => res.url().includes('/chat/history') && res.request().method() === 'POST');
    await page.getByTestId('chat-input').fill(question);
    await page.getByTestId('chat-send').click();
    expect((await saved).ok()).toBeTruthy();
  };
  await send('今天好累');
  const replaced = page.waitForResponse(res => res.url().includes('/chat/history/') && res.request().method() === 'POST');
  await page.getByRole('button', { name: '重新生成' }).click();
  expect((await replaced).status()).toBe(200);
  await page.getByRole('button', { name: '新增對話' }).click();
  await send('太貴了');
  await page.getByRole('button', { name: '對話紀錄' }).click();
  await page.getByRole('button', { name: '今天好累', exact: true }).click();
  await expect(page.getByTestId('chat-message-user')).toHaveText('今天好累');
  await page.reload();
  await expect(page.getByTestId('chat-message-user')).toHaveText('今天好累');
  await send('好啊');
  await expect(page.getByTestId('chat-message-assistant').last()).toContainText('輕鬆休閒');
  await page.getByRole('button', { name: '對話紀錄' }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '刪除對話：今天好累' }).click();
  await expect(page.getByTestId('chat-message-user')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '太貴了', exact: true })).toBeVisible();
});

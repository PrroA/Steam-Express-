import { expect, test } from '@playwright/test';

test('failed model download leaves chat usable', async ({ page }) => {
  await page.route('**/search-worker.js', route => route.abort());
  await page.goto('/ChatPage');
  await page.getByRole('button', { name: '開啟語意搜尋' }).click();
  await expect(page.getByText(/暫時無法開啟/)).toBeVisible();
  await page.getByTestId('chat-input').fill('怎麼付款');
  await page.getByTestId('chat-send').click();
  await expect(page.getByTestId('chat-message-assistant').last()).toContainText(/付款|信用卡/);
});

test('real browser embeddings find a game without server embeddings', async ({ page }) => {
  test.skip(process.env.TEST_BROWSER_MODEL !== 'true', 'Opt in to the model download');
  test.setTimeout(220000);
  page.on('console', msg => { if (msg.type() === 'error') console.warn(msg.text().split('?')[0].slice(0, 250)); });
  page.on('requestfailed', req => console.warn(req.url().split('?')[0], req.failure()?.errorText));
  await page.goto('/ChatPage');
  await page.getByRole('button', { name: '開啟語意搜尋' }).click();
  await expect(page.getByText(/語意搜尋已開啟|暫時無法開啟/)).toBeVisible({ timeout: 190000 });
  await expect(page.getByText('語意搜尋已開啟')).toBeVisible();
  const request = page.waitForRequest('**/chat/rag');
  await page.getByTestId('chat-input').fill('想跟一群人靠聊天抓出藏在我們之間的叛徒');
  await page.getByTestId('chat-send').click();
  expect((await request).postDataJSON().browserVector).toHaveLength(384);
  await expect(page.getByTestId('chat-message-assistant').last()).toContainText('Among Us');
  await page.getByRole('button', { name: '關閉語意搜尋' }).click();
  await expect(page.getByText(/首次下載/)).toBeVisible();
});

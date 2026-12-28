import { expect, test, type APIRequestContext } from '@playwright/test';
import { getApiBaseUrl, createTestAccount, registerUser, loginToken } from './helpers/api';

type CatalogGame = {
  id: number;
  isActive?: boolean;
};

async function expectNoMojibake(pageText: string) {
  const replacementCharacter = String.fromCharCode(0xfffd);
  const controlCharacters = /[\u0080-\u009f\uF000-\uF8FF]/u;
  expect(pageText.includes(replacementCharacter)).toBe(false);
  expect(pageText).not.toMatch(controlCharacters);
}

async function getDemoGameIds(request: APIRequestContext) {
  const response = await request.get(`${getApiBaseUrl()}/games`);
  expect(response.ok()).toBeTruthy();
  const games = (await response.json()) as CatalogGame[];
  const activeIds = games.filter((game) => game.isActive !== false).map((game) => game.id);
  expect(activeIds.length).toBeGreaterThanOrEqual(2);
  return activeIds.slice(0, 2);
}

test('members can hide a recommendation and undo it from preferences', async ({ page, request }) => {
  const account = createTestAccount('feedback');
  await registerUser(request, account);
  const token = await loginToken(request, account);
  await page.goto('/');
  await page.evaluate(value => localStorage.setItem('token', value), token);
  await page.goto('/ChatPage');
  const recommend = page.getByRole('button', { name: '推薦遊戲' });
  await recommend.click();
  const first = page.getByRole('combobox', { name: /的推薦偏好/ }).first();
  await expect(first).toBeVisible();
  const label = await first.getAttribute('aria-label');
  if (!label) throw new Error('Missing feedback label');
  await first.selectOption('hide');
  await expect(first).toHaveValue('hide');
  await page.reload();
  await recommend.click();
  await expect(first).toBeVisible();
  const original = page.getByRole('combobox', { name: label, exact: true });
  await expect(original).toHaveCount(0);
  await page.goto('/profile');
  await page.getByText(/管理推薦回饋/).click();
  await expect(original).toHaveValue('hide');
  await original.selectOption('');
  await expect(original).toHaveCount(0);
  await page.goto('/ChatPage');
  await recommend.click();
  await expect(original).toBeVisible();
});

test('AI demo flow exposes chat, product advice, and comparison advice', async ({ page, request }) => {
  const [firstGameId, secondGameId] = await getDemoGameIds(request);

  await page.goto('/ChatPage');
  await expect(page.getByTestId('ai-chat-page')).toBeVisible();
  await expect(page.getByLabel('本組預算', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: '按預算配遊戲' }).click();
  const budget = page.getByRole('spinbutton', { name: /本組預算/ });
  await budget.fill('45');
  await expect(page.getByText(/合計.*剩餘/)).toBeVisible();
  await page.getByRole('button', { name: '返回對話' }).click();
  await page.getByRole('button', { name: '按預算配遊戲' }).click();
  await expect(budget).toHaveValue('45');
  await page.getByRole('button', { name: '返回對話' }).click();
  await expectNoMojibake(await page.locator('body').innerText());
  await page.getByTestId('chat-input').fill('怎麼付款？');
  await page.getByTestId('chat-send').click();
  await expect(page.getByTestId('chat-message-user').last()).toContainText('怎麼付款');
  await expect(page.getByTestId('chat-message-assistant').last()).toContainText(/付款|訂單|結帳/);
  await expectNoMojibake(await page.locator('body').innerText());

  await page.getByTestId('chat-input').fill('assistant recommend an RPG under $30 and add to compare');
  await page.getByTestId('chat-send').click();
  await expect(page.getByTestId('shopping-agent-plan').last()).toBeVisible();
  await expect(page.getByTestId('shopping-agent-plan').last().getByRole('link', { name: '查看比較' })).toBeVisible();
  await expect(page.getByTestId('shopping-agent-plan').last().getByRole('link').first()).toHaveAttribute(
    'href',
    /\/compare\?ids=/
  );
  await expectNoMojibake(await page.locator('body').innerText());

  let summaries = 0;
  page.on('request', req => { if (req.url().endsWith('/api/ai-product-summary')) summaries++; });
  await page.goto(`/game/${firstGameId}`);
  await expect(page.getByTestId('ai-product-summary')).toBeVisible();
  await expectNoMojibake(await page.locator('body').innerText());
  expect(summaries).toBe(0);
  await page.getByTestId('ai-buying-advice-button').click();
  await expect(page.getByTestId('ai-buying-advice-result')).toBeVisible();
  const initialRequests = summaries;
  await page.getByTestId('ai-buying-advice-button').click();
  await page.getByTestId('ai-buying-advice-button').click();
  await expect(page.getByTestId('ai-buying-advice-result')).toBeVisible();
  expect(summaries).toBe(initialRequests);
  await expectNoMojibake(await page.locator('body').innerText());

  await page.goto(`/compare?ids=${firstGameId},${secondGameId}`);
  await expect(page.getByTestId('compare-ai-advice-button')).toBeVisible();
  await expectNoMojibake(await page.locator('body').innerText());
  await page.getByTestId('compare-ai-advice-button').click();
  await expect(page.getByTestId('compare-ai-advice-result')).toBeVisible();
  await expectNoMojibake(await page.locator('body').innerText());
});

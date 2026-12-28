import { expect, test } from '@playwright/test';
import {
  authHeaders,
  createTestAccount,
  getApiBaseUrl,
  loginToken,
  registerUser,
} from './helpers/api';

type CatalogGame = {
  id: number;
  isActive?: boolean;
  variants?: Array<{ id: string; stock: number }>;
};

test('demo flow can review cart, checkout, and complete demo payment', async ({ page, request }) => {
  const account = createTestAccount('demo_flow');
  const registerResponse = await registerUser(request, account);
  expect(registerResponse.ok()).toBeTruthy();
  const token = await loginToken(request, account);

  const gamesResponse = await request.get(`${getApiBaseUrl()}/games`);
  expect(gamesResponse.ok()).toBeTruthy();
  const games = (await gamesResponse.json()) as CatalogGame[];
  const game = games.find((item) => item.isActive !== false && item.variants?.some((variant) => variant.stock > 0));
  expect(game).toBeTruthy();
  const variant = game?.variants?.find((item) => item.stock > 0);

  const addCartResponse = await request.post(`${getApiBaseUrl()}/cart`, {
    data: { id: game?.id, variantId: variant?.id },
    headers: authHeaders(token),
  });
  expect(addCartResponse.ok()).toBeTruthy();

  await page.goto('/');
  await page.evaluate((value) => localStorage.setItem('token', value), token);
  await page.goto('/cart');

  await expect(page.getByTestId('cart-ai-review-result')).toHaveCount(0);
  await page.getByTestId('cart-ai-review').click();
  await expect(page.getByTestId('cart-ai-review-result')).toBeVisible();

  await page.getByTestId('checkout-next-payment').click();
  await expect(page.getByTestId('cart-ai-review')).toHaveCount(0);
  await page.getByTestId('checkout-email').fill('demo@example.com');
  await expect(page.getByTestId('checkout-shipping-address')).toHaveCount(0);
  await page.getByTestId('checkout-agree').check();
  await page.getByTestId('checkout-submit').click();

  await expect(page).toHaveURL(/\/orders\?orderId=/);
  const url = new URL(page.url());
  const orderId = url.searchParams.get('orderId');
  expect(orderId).toBeTruthy();
  if (!orderId) throw new Error('orderId is missing after checkout redirect');

  await expect(page.getByTestId('demo-quick-pay').first()).toBeVisible();
  await page.getByTestId('demo-quick-pay').first().evaluate((button) => {
    if (button instanceof HTMLButtonElement) button.click();
  });

  await expect.poll(
    async () => {
      const orderResponse = await request.get(`${getApiBaseUrl()}/orders/${orderId}`, {
        headers: authHeaders(token),
      });
      if (!orderResponse.ok()) return 'missing';
      const order = await orderResponse.json();
      return order.status;
    },
    { timeout: 15_000 }
  ).toBe('paid');
  await page.getByRole('link', { name: '查看我的遊戲庫' }).click();
  await expect(page.locator('main a[href="/orders/' + orderId + '"]')).toBeVisible();
  await page.goto('/game/' + game?.id);
  await expect(page.getByRole('heading', { name: '已在遊戲庫' })).toBeVisible();
  await expect(page.getByRole('button', { name: '加入購物車' })).toHaveCount(0);
  await page.getByRole('link', { name: '查看我的遊戲庫' }).click();
  await expect(page).toHaveURL(/\/library$/);
  const refund = await request.post(`${getApiBaseUrl()}/orders/${orderId}/refund`, {
    headers: authHeaders(token), data: {},
  });
  expect(refund.ok()).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('link', { name: '逛逛商店' })).toBeVisible();
  await page.goto('/game/' + game?.id);
  await expect(page.getByRole('button', { name: '加入購物車' })).toBeEnabled();
});

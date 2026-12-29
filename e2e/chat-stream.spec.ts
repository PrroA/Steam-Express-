import { expect, test } from '@playwright/test';

test('stopping and regenerating ignores late replies and keeps one question', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (!String(url).includes('/chat/rag')) return original(url, init);
      const { regenerate } = JSON.parse(String(init?.body));
      const encoder = new TextEncoder();
      return new Response(new ReadableStream({
        start(controller) {
          if (regenerate) {
            controller.enqueue(encoder.encode('event: done\ndata: {"reply":"第二次的回答"}\n\n'));
            controller.close();
          } else {
            controller.enqueue(encoder.encode('event: delta\ndata: {"text":"第一段預覽"}\n\n'));
            init?.signal?.addEventListener('abort', () => {
              document.body.dataset.cancelled = 'true';
              controller.enqueue(encoder.encode('event: done\ndata: {"reply":"應該捨棄的回答"}\n\n'));
              controller.close();
            });
          }
        },
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    };
  });
  await page.goto('/ChatPage');
  await page.getByTestId('chat-input').fill('怎麼付款？');
  await page.getByTestId('chat-send').click();
  await expect(page.getByText('第一段預覽')).toBeVisible();
  await page.getByRole('button', { name: '停止生成' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-cancelled', 'true');
  await page.getByRole('button', { name: '重新生成' }).click();
  await expect(page.getByText('第二次的回答')).toBeVisible();
  await expect(page.getByTestId('chat-message-user')).toHaveCount(1);
  await expect(page.getByText('應該捨棄的回答')).toHaveCount(0);
});

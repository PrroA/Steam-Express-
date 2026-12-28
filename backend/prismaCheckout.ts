import type { Prisma, PrismaClient } from '@prisma/client';
import { InventoryConflict } from './inventory';

type Line = { gameId: number; variantId: string; quantity: number; expectedPrice?: string };

function byVariant(a: Line, b: Line) {
  return a.gameId - b.gameId || (a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0);
}

export async function checkOwnership(tx: Prisma.TransactionClient, userId: number, ids: number[]) {
  const existing = await tx.order.findFirst({
    where: { userId, status: { in: ['pending', 'payment_failed', 'paid'] }, items: { some: { gameId: { in: ids } } } },
    select: { status: true },
  });
  if (existing) throw new InventoryConflict(existing.status === 'paid'
    ? '遊戲已在你的遊戲庫中。' : '已有這款遊戲的訂單，請到我的訂單查看。');
}

export async function checkoutPostgres(client: PrismaClient, userId: number, lines: Line[], checkoutKey: string) {
  return client.$transaction(tx => createOrder(tx, userId, lines, checkoutKey));
}

export async function createOrder(tx: Prisma.TransactionClient, userId: number, lines: Line[], checkoutKey: string,
  customerInfo?: Prisma.InputJsonObject) {
  if (typeof checkoutKey !== 'string' || !checkoutKey.trim() || checkoutKey.length > 128) {
    throw new InventoryConflict('請重新確認結帳資訊。');
  }
  if (!lines.length) throw new InventoryConflict('購物車是空的。');
  const merged = new Map<string, Line>();
  for (const line of lines) {
    const { gameId, variantId, quantity } = line;
    const key = gameId + ':' + variantId;
    const total = (merged.get(key)?.quantity ?? 0) + quantity;
    if (!Number.isInteger(gameId) || gameId < 1 || gameId > 2147483647 ||
        typeof variantId !== 'string' || !variantId.trim() ||
        !Number.isInteger(quantity) || quantity < 1 || total > 2147483647) {
      throw new InventoryConflict('請重新確認商品版本與數量。');
    }
    merged.set(key, { gameId, variantId, quantity: total, expectedPrice: line.expectedPrice });
  }

  // Acquire locks in a consistent order, including when carts list the same games in reverse.
  const sorted = [...merged.values()].sort(byVariant);
    // Serialize retries even before an order exists to lock.
    const [user] = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE`;
    if (!user) throw new InventoryConflict('找不到會員資料。');
    const existing = await tx.order.findUnique({
      where: { userId_checkoutKey: { userId, checkoutKey } },
      include: { items: true },
    });
    if (existing) {
      if (existing.items.length !== merged.size || existing.items.some(item =>
        merged.get(item.gameId + ':' + item.variantId)?.quantity !== item.quantity)) {
        throw new InventoryConflict('購物車內容已變更，請重新結帳。');
      }
      return existing;
    }
    if (new Set(sorted.map(line => line.gameId)).size !== sorted.length || sorted.some(line => line.quantity !== 1)) {
      throw new InventoryConflict('每款遊戲只能選一份，請移除重複商品後重新選擇。');
    }
    await checkOwnership(tx, userId, sorted.map(line => line.gameId));
    const items = [];
    let subtotalCents = 0;
    for (const line of sorted) {
      const { gameId, variantId, quantity } = line;
      const [game] = await tx.$queryRaw<Array<{ name: string }>>`
        SELECT name FROM games WHERE id = ${gameId} AND is_active FOR SHARE
      `;
      if (!game) throw new InventoryConflict('商品已下架或不存在。');
      const [variant] = await tx.$queryRaw<Array<{ name: string; price_cents: number }>>`
        UPDATE game_variants SET stock = stock - ${quantity}
        WHERE game_id = ${gameId} AND id = ${variantId} AND stock >= ${quantity}
        RETURNING name, price_cents
      `;
      if (!variant) throw new InventoryConflict('商品版本不存在或庫存不足。');
      if (line.expectedPrice && line.expectedPrice !== '$' + (variant.price_cents / 100).toFixed(2)) {
        throw new InventoryConflict('商品價格已變更，請移除後重新加入購物車。');
      }
      subtotalCents += variant.price_cents * quantity;
      if (subtotalCents > 2147483647) throw new InventoryConflict('訂單金額過高，請分開結帳。');
      items.push({ gameId, variantId, quantity, gameName: game.name, variantName: variant.name, unitPriceCents: variant.price_cents });
    }
    return tx.order.create({
      data: { userId, checkoutKey, customerInfo, history: [{ status: 'pending', at: new Date().toISOString() }],
        subtotalCents, shippingCents: 0, totalCents: subtotalCents, items: { create: items } },
      include: { items: true },
    });
}

export async function transitionPostgresOrder(
  client: PrismaClient, userId: number, orderId: string,
  next: 'paid' | 'payment_failed' | 'cancelled' | 'refunded',
) {
  return client.$transaction(async tx => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM orders WHERE id = ${orderId}::uuid AND user_id = ${userId} FOR UPDATE
    `;
    if (!locked) throw new InventoryConflict('找不到這筆訂單。');
    const where = { id: locked.id };
    const order = await tx.order.findUniqueOrThrow({ where, include: { items: true } });
    if (order.status === next) return order;
    const unpaid = order.status === 'pending' || order.status === 'payment_failed';
    const allowed = next === 'refunded' ? order.status === 'paid'
      : unpaid && ['paid', 'payment_failed', 'cancelled'].includes(next);
    if (!allowed) throw new InventoryConflict('訂單狀態已變更，請重新確認。');
    if (next === 'cancelled' || next === 'refunded') {
      for (const item of order.items.sort(byVariant)) {
        await tx.gameVariant.update({
          where: { gameId_id: { gameId: item.gameId, id: item.variantId } },
          data: { stock: { increment: item.quantity } },
        });
      }
    }
    const history = Array.isArray(order.history) ? order.history : [];
    return tx.order.update({ where, data: { status: next, history: [...history, { status: next, at: new Date().toISOString() }] }, include: { items: true } });
  });
}

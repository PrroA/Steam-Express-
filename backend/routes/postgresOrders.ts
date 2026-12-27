import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import type { CartItem, TypedAuthenticatedRequest } from '../../types/backend';
import { InventoryConflict } from '../inventory';
import { createOrder, transitionPostgresOrder } from '../prismaCheckout';
import { decode } from '../prismaGameRepository';
import { offer } from '../planner';
import type { RouteDeps } from './types';

type Row = Awaited<ReturnType<typeof createOrder>>;
function present(row: Row) {
  return {
    id: row.id, date: row.createdAt, status: row.status, total: row.totalCents / 100,
    customerInfo: row.customerInfo, statusHistory: row.history, fulfillmentStatus: 'pending_shipment',
    stockRestored: row.status === 'cancelled' || row.status === 'refunded',
    items: row.items.map(item => ({
      id: item.gameId, name: item.gameName, image: '', description: '',
      variantId: item.variantId, variantName: item.variantName, quantity: item.quantity,
      price: '$' + (item.unitPriceCents / 100).toFixed(2),
    })),
  };
}

function check(condition: unknown, message = '請重新確認商品版本與數量。'): asserts condition {
  if (!condition) throw new InventoryConflict(message);
}

export function registerPostgresOrders({ app, authenticate, isAdmin, state }: RouteDeps, db: PrismaClient) {
  function route(handler: (req: Request, res: Response, id: number) => Promise<unknown>): RequestHandler {
    return async (req, res) => {
      try {
        const { id, username } = (req as TypedAuthenticatedRequest<unknown>).user;
        const local = state.users.find(user => user.id === id && user.username === username);
        const member = await db.user.findUnique({ where: { id }, select: { username: true, passwordHash: true } });
        if (!local || member?.username !== username || local.password !== member.passwordHash) {
          return res.status(403).json({ message: '這個帳號目前無法使用購物服務。' });
        }
        await handler(req, res, id);
      } catch (error) {
        if (error instanceof InventoryConflict) return res.status(409).json({ message: error.message });
        console.error('Store request failed', error instanceof Error ? error.name : 'unknown');
        res.status(503).json({ message: '目前無法完成操作，請稍後再試。' });
      }
    };
  }

  const cartRoute = route(async (req, res, id) => {
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR NO KEY UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id }, select: { cart: true, cartKey: true } });
      let cart = user.cart as unknown as CartItem[];
      const body = req.body ?? {};
      if (req.method === 'GET') return cart.map(item => ({ ...item, checkoutKey: user.cartKey }));
      if (req.method === 'POST') {
        const bundle = req.path.endsWith('/bundle');
        const entries = bundle ? body.items : [body];
        check(Array.isArray(entries) && entries.length && entries.length <= 3);
        let total = 0;
        for (const entry of entries) {
          check(Number.isSafeInteger(entry?.id));
          const row = await tx.game.findFirst({ where: { id: entry.id, isActive: true },
            include: { variants: { orderBy: { position: 'asc' } } } });
          check(row, '找不到這項商品。');
          const game = decode(row);
          if (bundle) {
            const current = offer(game);
            check(current && current.cost === entry.cost && current.variant?.id === entry.variantId &&
              !cart.some(item => item.id === game.id), '組合內容已變更，請重新選擇。');
            total += current.cost;
            check(Number.isSafeInteger(body.budget) && total <= body.budget);
          }
          const variant = game.variants?.find(v => !entry.variantId || v.id === entry.variantId);
          check(variant);
          const found = cart.find(item => item.id === game.id && item.variantId === variant.id);
          check((found?.quantity ?? 0) < variant.stock, '商品庫存不足。');
          if (found) found.quantity++;
          else cart.push({ ...game, variantId: variant.id, variantName: variant.name, price: variant.price, quantity: 1 });
        }
      } else {
        const remove = req.method === 'DELETE';
        const variant = remove ? req.query.variantId : body.variantId;
        const item = cart.find(i => i.id === Number(req.params.id) && (!variant || i.variantId === variant));
        check(item);
        if (remove || body.quantity === 0) cart = cart.filter(i => i !== item);
        else {
          check(Number.isSafeInteger(body.quantity) && body.quantity > 0 && item.variantId);
          const current = await tx.gameVariant.findUnique({ where: { gameId_id: { gameId: item.id, id: item.variantId } } });
          check(current && current.stock >= body.quantity, '商品庫存不足。');
          item.quantity = body.quantity;
        }
      }
      const cartKey = randomUUID();
      await tx.user.update({ where: { id }, data: { cart: JSON.parse(JSON.stringify(cart)), cartKey } });
      return cart.map(item => ({ ...item, checkoutKey: cartKey }));
    });
    if (req.method === 'GET') return res.json(result);
    res.status(req.method === 'POST' ? 201 : 200).json({ cart: result, message: '購物車已更新。' });
  });
  app.get('/cart', authenticate, cartRoute);
  app.post(['/cart', '/cart/bundle'], authenticate, cartRoute);
  app.patch('/cart/:id', authenticate, cartRoute);
  app.delete('/cart/:id', authenticate, cartRoute);

  app.post('/checkout', authenticate, route(async (req, res, userId) => {
    const order = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE`;
      const { cart, cartKey } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { cart: true, cartKey: true } });
      const key = req.body?.checkoutKey;
      check(typeof key === 'string' && key.length <= 128 && key.trim(), '請重新整理購物車。');
      if (key !== cartKey) {
        const previous = await tx.order.findUnique({ where: { userId_checkoutKey: { userId, checkoutKey: key } }, include: { items: true } });
        check(previous, '購物車已變更，請重新整理。');
        return previous;
      }
      const lines = (cart as unknown as CartItem[]).map(item => ({
        gameId: item.id, variantId: item.variantId ?? '', quantity: item.quantity, expectedPrice: item.price,
      }));
      const info: Record<string, string> = {};
      for (const field of ['fullName', 'phone', 'contactEmail', 'shippingAddress', 'orderNote', 'paymentMethod']) {
        if (typeof req.body[field] === 'string') info[field] = req.body[field].trim();
      }
      const created = await createOrder(tx, userId, lines, key, info);
      await tx.user.update({ where: { id: userId }, data: { cart: [], cartKey: null } });
      return created;
    });
    res.json({ message: '結帳成功！', order: present(order) });
  }));

  app.get('/orders', authenticate, route(async (_req, res, userId) => {
    const orders = await db.order.findMany({ where: { userId }, include: { items: true }, orderBy: { createdAt: 'desc' } });
    res.json(orders.map(present));
  }));
  app.get('/admin/orders', authenticate, isAdmin, route(async (_req, res) => {
    const orders = await db.order.findMany({ include: { items: true }, orderBy: { createdAt: 'desc' } });
    res.json(orders.map(row => ({ ...present(row), userId: row.userId })));
  }));
  const detail = route(async (req, res, userId) => {
    const id = req.params.orderId ?? req.body?.orderId;
    const valid = typeof id === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
    const row = valid && await db.order.findFirst({ where: { id, userId }, include: { items: true } });
    if (!row) return res.status(404).json({ message: '找不到這筆訂單。' });
    if (req.method === 'GET') return res.json(present(row));
    const next = req.path.endsWith('/cancel') ? 'cancelled' : req.path.endsWith('/refund') ? 'refunded'
      : req.body?.simulateFailure ? 'payment_failed' : 'paid';
    const updated = await transitionPostgresOrder(db, userId, id, next);
    const messages = { cancelled: '訂單已取消', refunded: '退款完成', paid: '付款完成', payment_failed: '付款未成功，請再試一次。' };
    res.status(next === 'payment_failed' ? 400 : 200).json({ message: messages[next], order: present(updated) });
  });
  app.get('/orders/:orderId', authenticate, detail);
  app.post('/orders/:orderId/cancel', authenticate, detail);
  if (process.env.PG_DEMO_PAY === 'true' && process.env.NODE_ENV !== 'production') {
    app.post(['/orders/:orderId/refund', '/pay'], authenticate, detail);
  }
  app.post('/pay', authenticate, (_req, res) => res.status(503).json({ message: '目前無法使用快速付款。' }));
  app.use(['/create-payment-intent', '/confirm-payment-intent', '/stripe/webhook', '/admin/orders', '/orders'],
    (_req, res) => res.status(503).json({ message: '這項服務暫時無法使用。' }));
}

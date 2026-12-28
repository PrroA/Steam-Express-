import { feedbackByGame } from './recommendationFeedback';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { AppState, CartItem, Order } from '../types/backend';
import { decode } from './prismaGameRepository';
import { InventoryConflict } from './inventory';

// A private, short-lived view for one request. Never persist this as SQLite state.
export async function loadChatView(db: PrismaClient, userId?: number) {
  const { games, member } = await db.$transaction(async tx => {
    const rows = await tx.game.findMany({
      where: { isActive: true }, orderBy: { id: 'asc' },
      include: { variants: { orderBy: { position: 'asc' } } },
    });
    const member = userId === undefined ? null : await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true, wishlist: true, cart: true, cartKey: true,
        feedback: { select: { gameId: true, choice: true } },
        orders: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true, createdAt: true, status: true, totalCents: true,
            items: { select: { gameId: true, gameName: true, quantity: true, unitPriceCents: true } },
          },
        },
      },
    });
    return { games: rows.map(decode), member };
  }, { isolationLevel: 'RepeatableRead' });
  const state: AppState = {
    games, users: [], reviews: {}, resetTokens: {}, carts: {}, orders: {}, wishlists: {}, feedback: {},
  };
  if (member) {
    state.feedback[member.id] = feedbackByGame(member.feedback);
    state.wishlists[member.id] = [...member.wishlist];
    state.carts[member.id] = member.cart as unknown as CartItem[];
    state.orders[member.id] = member.orders.map((row): Order => ({
      id: row.id, date: row.createdAt.toISOString(), total: row.totalCents / 100,
      status: row.status, statusHistory: [], fulfillmentStatus: 'pending_shipment',
      items: row.items.map(item => ({
        id: item.gameId, name: item.gameName, quantity: item.quantity,
        price: '$' + (item.unitPriceCents / 100).toFixed(2), image: '', description: '',
      })),
    }));
  }
  const originalCart = JSON.stringify(member?.cart);
  async function saveActions() {
    if (!member) return;
    const { id, cartKey, wishlist } = member;
    const cart = state.carts[id];
    const changedCart = JSON.stringify(cart) !== originalCart;
    const changedList = state.wishlists[id].length !== wishlist.length;
    if (!changedCart && !changedList) return;
    const conflict = () => new InventoryConflict('商品或購物車已變更，請重新確認後再試。');
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR NO KEY UPDATE`;
      if (changedCart) {
        for (const item of [...cart].sort((a, b) => a.id - b.id)) {
          if (!item.variantId) throw conflict();
          const [current] = await tx.$queryRaw<{ price_cents: number; stock: number }[]>`
            SELECT v.price_cents, v.stock FROM games g JOIN game_variants v ON v.game_id = g.id
            WHERE g.id = ${item.id} AND g.is_active AND v.id = ${item.variantId} FOR SHARE`;
          if (!current || current.stock < item.quantity ||
              item.price !== '$' + (current.price_cents / 100).toFixed(2)) throw conflict();
        }
      }
      if (changedList) {
        const gameId = state.wishlists[id][wishlist.length];
        const [game] = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM games WHERE id = ${gameId} AND is_active FOR SHARE`;
        if (!game) throw conflict();
      }
      const result = await tx.user.updateMany({
        where: { id, ...(changedCart && { cartKey }), ...(changedList && { wishlist: { equals: wishlist } }) },
        data: {
          ...(changedCart && { cart: JSON.parse(JSON.stringify(cart)), cartKey: randomUUID() }),
          ...(changedList && { wishlist: state.wishlists[id] }),
        },
      });
      if (!result.count) throw conflict();
    });
  }
  return { state, saveActions };
}

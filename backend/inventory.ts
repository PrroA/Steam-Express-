import type { AppState, CartItem, Game, GameVariant, Order } from '../types/backend';

export class InventoryConflict extends Error {}

function planStock(games: Game[], items: CartItem[], restore: boolean) {
  const changes = new Map<GameVariant, number>();
  for (const item of items) {
    const game = games.find(g => g.id === item.id);
    if (!game || (!restore && game.isActive === false)) {
      throw new InventoryConflict('商品已下架或不存在，請重新確認商品。');
    }
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
      throw new InventoryConflict('商品數量有誤，請重新確認。');
    }
    if (!item.variantId && !game.variants?.length) continue;
    const variant = game.variants?.find(v => v.id === item.variantId);
    if (!variant) throw new InventoryConflict('找不到原本的商品版本，請聯絡客服。');
    const stock = (changes.get(variant) ?? variant.stock) + (restore ? item.quantity : -item.quantity);
    if (!Number.isSafeInteger(stock) || stock < 0) throw new InventoryConflict(game.name + ' 庫存不足');
    changes.set(variant, stock);
  }
  return changes;
}

// Keep synchronous in-memory changes consistent with the SQLite transaction.
function commitStock(changes: Map<GameVariant, number>, save: () => void, rollback: () => void) {
  const before = new Map<GameVariant, number>();
  for (const [variant, stock] of changes) {
    before.set(variant, variant.stock);
    variant.stock = stock;
  }
  try {
    save();
  } catch (error) {
    for (const [variant, stock] of before) variant.stock = stock;
    rollback();
    throw error;
  }
}

export function commitCheckout(state: AppState, userId: number, order: Order, save: () => void) {
  const cart = state.carts[userId];
  const orders = state.orders[userId];
  const changes = planStock(state.games, order.items, false);
  state.orders[userId] = [...(orders ?? []), order];
  state.carts[userId] = [];
  commitStock(changes, save, () => {
    state.carts[userId] = cart;
    if (orders) state.orders[userId] = orders;
    else delete state.orders[userId];
  });
}

export function commitRestock(games: Game[], order: Order, update: (draft: Order) => void, save: () => void) {
  if (order.stockRestored) return;
  const changes = planStock(games, order.items, true);
  const draft = { ...order, statusHistory: [...order.statusHistory], stockRestored: true };
  update(draft);
  const before = { ...order };
  Object.assign(order, draft);
  commitStock(changes, save, () => {
    Object.assign(order, before);
    if (before.stockRestored === undefined) delete order.stockRestored;
  });
}

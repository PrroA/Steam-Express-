/** @jest-environment node */
import { commitCheckout, commitRestock, InventoryConflict } from '../backend/inventory';
import type { AppState, Order } from '../types/backend';

function fixture() {
  const variant = { id: 'standard', name: 'Standard', price: '$5', stock: 1 };
  const game = { id: 1, name: 'Game', price: '$5', description: '', image: '', variants: [variant], isActive: true };
  const item = { ...game, variantId: variant.id, quantity: 1 };
  const state: AppState = {
    games: [game], carts: { 1: [item] }, orders: {}, reviews: {}, users: [], wishlists: {}, feedback: {}, resetTokens: {},
  };
  const order: Order = { id: 'a', status: 'pending', date: '', total: 5, items: [item], statusHistory: [] };
  return { state, game, variant, item, order };
}

const fail = () => { throw new Error('write failed'); };
const cancel = (draft: Order) => {
  draft.status = 'cancelled';
  draft.statusHistory.push({ status: 'cancelled', at: 'now' });
};

test('checks the combined quantity before making any stock change', () => {
  const { state, order, item, variant } = fixture();
  order.items.push({ ...item });
  const save = jest.fn();
  expect(() => commitCheckout(state, 1, order, save)).toThrow(InventoryConflict);
  expect(variant.stock).toBe(1);
  expect(save).not.toHaveBeenCalled();
});

test('rejects inactive games and stale versions', () => {
  const { state, game, order, item } = fixture();
  game.isActive = false;
  expect(() => commitCheckout(state, 1, order, fail)).toThrow(InventoryConflict);
  game.isActive = true;
  item.variantId = 'missing';
  expect(() => commitCheckout(state, 1, order, fail)).toThrow(InventoryConflict);
});

test('rolls back failed writes and restores the last unit only once', () => {
  const { state, order, item, variant } = fixture();
  const save = jest.fn();
  expect(() => commitCheckout(state, 1, order, fail)).toThrow('write failed');
  expect(state.carts[1]).toEqual([item]);
  expect(state.orders[1]).toBeUndefined();
  expect(variant.stock).toBe(1);
  commitCheckout(state, 1, order, save);
  expect(state.carts[1]).toEqual([]);
  expect(() => commitCheckout(state, 2, order, save)).toThrow(InventoryConflict);
  expect(() => commitRestock(state.games, order, cancel, fail)).toThrow('write failed');
  expect(order.statusHistory).toEqual([]);
  expect(order.status).toBe('pending');
  expect(order.stockRestored).toBeUndefined();
  expect(variant.stock).toBe(0);
  commitRestock(state.games, order, cancel, save);
  commitRestock(state.games, order, cancel, save);
  expect(variant.stock).toBe(1);
  expect(order.statusHistory).toHaveLength(1);
  expect(save).toHaveBeenCalledTimes(2);
});

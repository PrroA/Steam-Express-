import { cents, offer, plan, parseRequest } from '../backend/planner';

const game = { id: 1, name: 'A', price: '$10.20', description: 'RPG', image: '' };
const variant = { id: 'a', name: 'A', stock: 1, price: '$10.20' };

test('parses explicit budget, count and exclusions independently', () => {
  expect(parseRequest('1,500 元買兩款 RPG，不要恐怖')).toEqual({
    budget: '1500',
    count: 2,
    include: ['RPG'],
    exclude: ['恐怖'],
  });
});
test('never treats invalid prices or sold-out versions as free', () => {
  expect(cents('$1.001')).toBeNaN();
  expect(offer({ ...game, isActive: false })).toBeUndefined();
  expect(offer({ ...game, variants: [{ ...variant, stock: 0 }] })).toBeUndefined();
  expect(offer({ ...game, variants: [variant, { ...variant, price: '$1', stock: 0 }] }).cost).toBe(
    1020
  );
});
test('requires exact count, ranks by fit and observes the cent boundary', () => {
  const pool = [1, 2, 3].map((id) => ({ ...offer({ ...game, id }), score: id, reason: '' }));
  expect(plan(pool, 2039, 2)).toEqual([]);
  expect(plan(pool, 2040, 2)[0].score).toBe(5);
  expect(plan(pool, 2040, 2)).toHaveLength(3);
  expect(plan(pool, 9999, 4)).toEqual([]);
});

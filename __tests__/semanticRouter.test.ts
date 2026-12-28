/** @jest-environment node */
import { routeCatalogIntent } from '../backend/semanticRouter';
import { semanticScores } from '../backend/hybridSearch';
import { missingGames } from '../backend/popularGames';

const message = '我想扮演一位西部牛仔';

test('only a distinct catalog match promotes a service request to read-only search', async () => {
  const load = async () => new Map([[1, 25], [2, 20], [3, 4]]);
  const result = await routeCatalogIntent('service', message, load);
  expect(result.intent).toBe('search');
  expect([...result.candidates.keys()]).toEqual([1, 2]);
  for (const values of [[14, 5], [23, 22], [42], []]) {
    const weak = async () => new Map(values.map((score, i) => [i, score]));
    expect((await routeCatalogIntent('service', message, weak)).intent).toBe('service');
  }
});

test('account questions and protected operations never require a vector lookup', async () => {
  const load = jest.fn();
  for (const intent of ['order-care', 'order-status', 'cart-review', 'shopping-agent', 'comparison'] as const) {
    expect((await routeCatalogIntent(intent, message, load)).intent).toBe(intent);
  }
  for (const question of ['我想申請退款', '我想查訂單', '介紹一下北歐神話', '我想修改帳戶']) {
    expect((await routeCatalogIntent('service', question, load)).intent).toBe('service');
  }
  expect(load).not.toHaveBeenCalled();
});

test('model errors preserve the original route', async () => {
  const offline = async () => { throw new Error('offline'); };
  expect((await routeCatalogIntent('service', message, offline)).intent).toBe('service');
  expect((await routeCatalogIntent('search', message, offline)).intent).toBe('search');
});

test('SQLite shares only catalog vectors and refreshes changed descriptions', async () => {
  const games = missingGames([]).slice(0, 2);
  const original = global.fetch;
  const vector = Array(1024).fill(1);
  const request = jest.fn(async (_url, init) => ({
    ok: true, json: async () => ({ embeddings: JSON.parse(init.body).input.map(() => vector) }),
  }));
  global.fetch = request as unknown as typeof fetch;
  try {
    await semanticScores(undefined, games, message);
    await semanticScores(undefined, games, '其他需求');
    expect(request).toHaveBeenCalledTimes(3);
    games[0].description += '更新';
    await semanticScores(undefined, games, message);
    expect(request).toHaveBeenCalledTimes(5);
  } finally {
    global.fetch = original;
  }
});

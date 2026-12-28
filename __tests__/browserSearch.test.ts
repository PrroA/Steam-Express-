import { browserScores } from '../backend/browserSearch';
import index from '../backend/browserIndex.json';
import { missingGames } from '../backend/popularGames';
import { routeCatalogIntent } from '../backend/semanticRouter';

const games = missingGames([]);
const vector = index.rows[0].vector.map(x => x / 100000);

test('invalid browser vectors cannot override the existing search', () => {
  for (const value of [undefined, {}, [], [1], Array(384).fill(0), Array(384).fill(NaN), Array(384).fill(1)]) {
    expect(browserScores(games, value)).toBeUndefined();
  }
});

test('matches current catalog content rather than static IDs and skips stale games', () => {
  const catalog = games.map(game => ({ ...game, id: game.id + 100 }));
  catalog[0].description += ' updated';
  catalog[1].isActive = false;
  const scores = browserScores(catalog, vector);
  expect(scores.size).toBe(catalog.length - 2);
  expect(scores.has(catalog[0].id)).toBe(false);
  expect(scores.has(catalog[1].id)).toBe(false);
  expect(scores.has(catalog[2].id)).toBe(true);
});

test('browser scores cannot turn unrelated or support questions into purchases', async () => {
  const load = async () => new Map([[1, 60], [2, 2]]);
  for (const text of ['我喜歡吃火鍋', '我想取消訂單', '想去海邊度假']) {
    expect((await routeCatalogIntent('service', text, load, true)).intent).toBe('service');
  }
});

/** @jest-environment node */
import { missingGames } from '../backend/popularGames';
import { documentFor, semanticScores } from '../backend/hybridSearch';
import { buildProductSearch } from '../backend/routes/chatRoutes';
import type { AppState } from '../types/backend';
import type { PrismaClient } from '@prisma/client';

test('catalog expansion preserves existing games and is repeatable', () => {
  const games = missingGames([]);
  expect(games).toHaveLength(25);
  expect(missingGames(games)).toEqual([]);
  const rest = missingGames([{ id: 91, name: ' balatro ' }]);
  expect(rest).toHaveLength(24);
  expect(rest[0].id).toBe(92);
});

test('semantic results change ranking without bypassing budget or stock', () => {
  const games = missingGames([]);
  const state = { games } as AppState;
  const target = games.find(g => g.name === 'Portal 2')!;
  const query = '想找 15 美元以內的遊戲';
  const scores = new Map([[target.id, 65], [games[1].id, 90]]);
  const search = () => buildProductSearch(state, query, null, undefined, scores).sources;
  expect(search()[0].gameId).toBe(target.id);
  expect(search().some(s => s.gameId === games[1].id)).toBe(false);
  target.variants![0].stock = 0;
  expect(search().some(s => s.gameId === target.id)).toBe(false);
  expect(buildProductSearch(state, '想找下班後放鬆的遊戲', null).sources[0].title)
    .toMatch(/Balatro|Stardew Valley/);
});

test('stale embeddings are ignored and malformed vectors never reach SQL', async () => {
  const games = missingGames([]);
  const db = { $queryRaw: jest.fn().mockResolvedValue([
    { game_id: games[0].id, content: documentFor(games[0]), similarity: 0.8 },
    { game_id: games[1].id, content: 'old', similarity: 0.99 },
  ]) };
  const original = global.fetch;
  try {
    global.fetch = jest.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ embeddings: [Array(1024).fill(1)] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ embeddings: [[1]] }) });
    const client = db as unknown as PrismaClient;
    const scores = await semanticScores(client, games, '放鬆');
    expect([...scores.keys()]).toEqual([games[0].id]);
    await expect(semanticScores(client, games, '放鬆')).rejects.toThrow('Invalid embedding');
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  } finally {
    global.fetch = original;
  }
});

import { buildPlayerPicks } from '../services/playerPicks';
import { buildPersonalizationProfile } from '../backend/recommendations/preferences';
import { rankRecommendations } from '../backend/recommendations/ranking';
import { getPersonalizedReasons } from '../backend/recommendations/explanations';
import type { AppState, Game } from '../types/backend';

function game(id: number, stock = 5): Game {
  return {
    id, name: 'Game ' + id, description: 'RPG', price: '$10', image: '',
    variants: [{ id: 'base', name: 'Base', price: '$10', stock }],
  };
}

const games = [game(1), game(2), game(3), game(4), game(5, 0)];
const state: AppState = {
  games, feedback: { 1: { 2: 'hide', 4: 'like' } },
  users: [], reviews: {}, carts: {}, orders: {}, wishlists: {}, resetTokens: {},
};
const history = { owned: [1], cart: [], wishes: [] };

test('recommendation quality: chat and player picks exclude owned, hidden and sold-out games', () => {
  const profile = buildPersonalizationProfile(state, 1);
  profile.purchasedIds.add(1);
  const ranked = rankRecommendations(games, '推薦遊戲', profile);
  const { pool, recommendations } = buildPlayerPicks(
    games, { enabled: true, favorites: [], views: [] }, history, state.feedback[1]
  );
  expect(ranked.map(g => g.id)).toEqual([4, 3]);
  expect(pool.map(item => item.game.id)).toEqual([4, 3]);
  expect(recommendations[0].game.id).toBe(4);
  expect(getPersonalizedReasons(ranked[0], profile)).toContain(pool[0].reason);
  expect(games.map(g => g.id)).toEqual([1, 2, 3, 4, 5]);
});

test('recommendation quality: opting out disables boosts without restoring excluded games', () => {
  const settings = { enabled: false, favorites: [], views: [4] };
  const result = buildPlayerPicks(games, settings, history, state.feedback[1]);
  expect(result.interests).toEqual([]);
  expect(result.pool.map(item => item.game.id)).toEqual([3, 4]);
  expect(result.pool).toEqual(buildPlayerPicks(games, settings, history, { 2: 'hide' }).pool);
});

import { feedbackScore, likedReason, type Feedback } from '../backend/recommendationFeedback';
import { isExcluded } from '../backend/recommendations/catalog';
import { genreNames, tags, offer, type Genre, type PickItem } from '../backend/planner';
import { buildAiRecommendations } from '../services/aiRecommendationService';
import type { Game } from '../types/domain';

export type Settings = { enabled: boolean; favorites: Genre[]; views: number[] };
export type PlayerHistory = { cart: number[]; owned: number[]; wishes: number[] };

export function buildPlayerPicks(
  games: Game[], settings: Settings, history: PlayerHistory, feedback: Feedback
) {
  const { cart, owned } = history;
  const wishes = settings.enabled ? history.wishes : [];
  const views = settings.enabled ? settings.views : [];
  const favorites = settings.enabled ? settings.favorites : [];
  const signals = games.map((game) => ({
    tags: tags(game.description),
    weight:
      Number(views.includes(game.id)) +
      2 * Number(wishes.includes(game.id)) +
      3 * Number(settings.enabled && owned.includes(game.id)) +
      2 * Number(settings.enabled && cart.includes(game.id)),
  }));
  const interests = genreNames
    .map((name) => ({
      name,
      weight: signals.reduce((sum, s) => sum + (s.tags.includes(name) ? s.weight : 0), 0),
    }))
    .filter((s) => s.weight)
    .sort((a, b) => b.weight - a.weight);
  const exclusions = { purchasedIds: new Set(owned), feedback };
  const ranked = buildAiRecommendations({
    games: games.filter(g => !isExcluded(g.id, exclusions) && !cart.includes(g.id)),
    recentlyViewedGames: [],
    limit: games.length,
    preference: {
      recentlyViewedIds: views,
      wishlistIds: wishes,
      averagePrice: 0,
      topKeywords: [],
    },
  });
  const pool: PickItem[] = [];
  for (const { game, score, reasons } of ranked) {
    const item = offer(game);
    if (!item) continue;
    const labels = tags(game.description);
    const favorite = favorites.find((name) => labels.includes(name));
    const related = interests.find((s) => labels.includes(s.name));
    const choice = settings.enabled ? feedback[game.id] : undefined;
    const reason = choice === 'like' ? likedReason : favorite
      ? '符合你選的「' + favorite + '」'
      : wishes.includes(game.id) || views.includes(game.id)
        ? reasons[0]
        : related
          ? '你常關注「' + related.name + '」類遊戲'
          : '符合預算，且目前有貨';
    pool.push({
      ...item,
      reason,
      score: score + feedbackScore(choice) + (favorite ? 50 : 0) + Math.min(24, (related?.weight || 0) * 4),
    });
  }
  pool.sort((a, b) => b.score - a.score || a.cost - b.cost);
  const recommendations = pool
    .filter((p) => p.score > 40)
    .slice(0, 3)
    .map((p) => ({
      game: p.game,
      score: p.score,
      reasons: [p.reason],
    }));
  return { interests, pool, recommendations };
}

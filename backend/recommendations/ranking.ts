import type { Game } from '../../types/backend';
import { tags } from '../planner';
import { feedbackScore } from '../recommendationFeedback';
import { beginnerScore } from '../gameKnowledge';
import { hybridBonus, matchesPlayStyle } from '../hybridSearch';
import { wantsLibraryRecommendations } from '../chatIntent';
import { shoppingPreferences, matchesPreferences } from '../shoppingConversation';
import { getAvailableStock, getGameLowestPrice, isCandidate } from './catalog';
import { getGameTerms, type PersonalizationProfile } from './preferences';
import { extractBudget, type ProductSearchIntent } from './criteria';

function getPersonalizedScore(game: Game, profile: PersonalizationProfile | null) {
  if (!profile?.hasSignals) return 0;

  let score = 0;
  if (profile.wishlistIds.has(game.id)) score += 24;
  if (profile.cartIds.has(game.id)) score += 18;
  if (profile.recentlyViewedIds.has(game.id)) score += 10;
  score += libraryAffinity(game, profile);

  const overlap = getGameTerms(game).filter((term) => profile.interestTerms.has(term)).length;
  score += Math.min(overlap * 3, 12);
  if (profile.averagePrice > 0) {
    const price = getGameLowestPrice(game);
    const closeness = Math.max(0, 1 - Math.abs(price - profile.averagePrice) / Math.max(1, profile.averagePrice));
    score += Math.round(closeness * 8);
  }
  return score + feedbackScore(profile.feedback[game.id]);
}

function libraryAffinity(game: Game, profile: PersonalizationProfile) {
  const matches = tags(game.description || '').reduce(
    (sum, genre) => sum + (profile.libraryGenres.get(genre) || 0), 0
  );
  return Math.min(matches, 4) * 6;
}

export function scoreGameForSearch(game: Game, intent: ProductSearchIntent, profile: PersonalizationProfile | null) {
  const price = getGameLowestPrice(game);
  const stock = getAvailableStock(game);
  const gameText = `${game.name} ${game.description || ''}`.toLowerCase();
  let score = getPersonalizedScore(game, profile);

  if (stock > 0) score += 8;
  if (intent.onlyInStock && stock <= 0) score -= 80;
  if (intent.labels.includes('輕鬆入門')) score += beginnerScore(game);

  if (intent.budgetMax !== null) {
    if (price <= intent.budgetMax) score += 30 + Math.max(0, intent.budgetMax - price) / 4;
    else score -= Math.min((price - intent.budgetMax) * 2, 60);
  }

  for (const term of intent.terms) {
    if (gameText.includes(term)) score += 14;
  }

  for (const term of intent.avoidTerms) {
    if (gameText.includes(term)) score -= 45;
  }

  if (intent.labels.length === 0 && /rpg|fantasy|adventure/i.test(gameText)) score += 3;
  return score;
}

export function scoreGameForDecision({
  game,
  budget,
  decisionTerms,
  profile,
}: {
  game: Game;
  budget: number | null;
  decisionTerms: string[];
  profile: PersonalizationProfile | null;
}) {
  const price = getGameLowestPrice(game);
  const stock = getAvailableStock(game);
  const gameText = `${game.name} ${game.description || ''}`.toLowerCase();
  let score = getPersonalizedScore(game, profile);

  if (stock > 0) score += Math.min(stock / 4, 10);
  if (budget !== null) {
    if (price <= budget) {
      score += 35;
      score += Math.max(0, budget - price) / 3;
    } else {
      score -= Math.min((price - budget) * 1.5, 45);
    }
  }

  for (const term of decisionTerms) {
    if (gameText.includes(term)) score += 12;
  }

  if (/rpg|fantasy|adventure/i.test(gameText)) score += 4;
  return score;
}

export function rankRecommendations(
  games: Game[], message: string, profile: PersonalizationProfile, scores?: Map<number, number>
) {
  const libraryRequest = wantsLibraryRecommendations(message);
  const budget = extractBudget(message);
  const preferences = shoppingPreferences(message);
  const cheapIntent = /(便宜|低價|預算|cheap|price)/i.test(message);
  const stockIntent = /(庫存|現貨|stock)/i.test(message);
  const personalIntent = /(我的|我喜歡|適合我|個人|personal|for me)/i.test(message);
  const activeGames = games.filter(game =>
    isCandidate(game, profile, budget) && matchesPlayStyle(game, message, scores) && matchesPreferences(game, preferences));
  return activeGames.sort((a, b) => {
    if (libraryRequest) {
      const affinity = libraryAffinity(b, profile) + feedbackScore(profile.feedback[b.id])
        - libraryAffinity(a, profile) - feedbackScore(profile.feedback[a.id]);
      if (affinity) return affinity;
    }
    if (/新手|入門/.test(message) && beginnerScore(a) !== beginnerScore(b)) return beginnerScore(b) - beginnerScore(a);
    const personalDelta = getPersonalizedScore(b, profile) - getPersonalizedScore(a, profile);
    const delta = hybridBonus(b, message, scores) - hybridBonus(a, message, scores);
    if (delta && delta + personalDelta !== 0) return delta + personalDelta;
    if ((personalIntent || profile?.hasSignals) && personalDelta !== 0) return personalDelta;
    if (stockIntent) return getAvailableStock(b) - getAvailableStock(a);
    if (cheapIntent) return getGameLowestPrice(a) - getGameLowestPrice(b);
    return getAvailableStock(b) - getAvailableStock(a) || getGameLowestPrice(a) - getGameLowestPrice(b);
  });
}

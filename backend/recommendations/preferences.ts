import type { AppState, Game, GptReplyBody } from '../../types/backend';
import { tags, type Genre } from '../planner';
import { normalizeOrderStatus } from '../orderStatus';
import type { Feedback } from '../recommendationFeedback';

export type ClientPreferenceProfile = NonNullable<GptReplyBody['clientProfile']>;
export type PersonalizationProfile = {
  userId: number | null;
  wishlistIds: Set<number>;
  cartIds: Set<number>;
  purchasedIds: Set<number>;
  feedback: Feedback;
  libraryGenres: Map<Genre, number>;
  recentlyViewedIds: Set<number>;
  interestTerms: Set<string>;
  averagePrice: number;
  checkoutCreatedCount: number;
  hasSignals: boolean;
};

export function extractInterestTerms(text: string) {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length >= 3);
}

export function getGameTerms(game: Game) {
  return extractInterestTerms(`${game.name} ${game.description || ''}`);
}

function normalizeClientProfile(clientProfile?: ClientPreferenceProfile) {
  const normalizeIds = (ids?: number[]) =>
    Array.isArray(ids)
      ? ids
          .map((id) => Number(id))
          .filter((id) => Number.isInteger(id) && id > 0)
          .slice(0, 12)
      : [];

  return {
    recentlyViewedIds: normalizeIds(clientProfile?.recentlyViewedIds),
    wishlistIds: normalizeIds(clientProfile?.wishlistIds),
    cartIds: normalizeIds(clientProfile?.cartIds),
    interactedGameIds: normalizeIds(clientProfile?.interactedGameIds),
    recentlyViewedNames: Array.isArray(clientProfile?.recentlyViewedNames)
      ? clientProfile.recentlyViewedNames.map((name) => String(name || '').trim()).filter(Boolean).slice(0, 8)
      : [],
    topKeywords: Array.isArray(clientProfile?.topKeywords)
      ? clientProfile.topKeywords.map((keyword) => String(keyword || '').trim()).filter(Boolean).slice(0, 8)
      : [],
    averagePrice: Number(clientProfile?.averagePrice || 0),
    checkoutCreatedCount: Math.max(0, Number(clientProfile?.checkoutCreatedCount || 0)),
  };
}

export function hasClientPreferenceSignals(clientProfile?: ClientPreferenceProfile) {
  const normalized = normalizeClientProfile(clientProfile);
  return (
    normalized.recentlyViewedIds.length > 0 ||
    normalized.wishlistIds.length > 0 ||
    normalized.cartIds.length > 0 ||
    normalized.interactedGameIds.length > 0 ||
    normalized.recentlyViewedNames.length > 0 ||
    normalized.topKeywords.length > 0 ||
    normalized.averagePrice > 0 ||
    normalized.checkoutCreatedCount > 0
  );
}

export function buildPersonalizationProfile(
  state: AppState,
  userId: number | null,
  clientProfile?: ClientPreferenceProfile
): PersonalizationProfile {
  const normalizedClientProfile = normalizeClientProfile(clientProfile);
  const wishlistIds = new Set([
    ...(userId ? state.wishlists[userId] || [] : []),
    ...normalizedClientProfile.wishlistIds,
  ]);
  const cartIds = new Set([
    ...(userId ? (state.carts[userId] || []).map((item) => item.id) : []),
    ...normalizedClientProfile.cartIds,
  ]);
  const feedback = userId ? state.feedback[userId] || {} : {};
  const purchasedIds = new Set<number>();
  const libraryGenres = new Map<Genre, number>();
  const recentlyViewedIds = new Set([
    ...normalizedClientProfile.recentlyViewedIds,
    ...normalizedClientProfile.interactedGameIds,
  ]);
  const interestTerms = new Set<string>();

  const addGameTerms = (gameId: number) => {
    const game = state.games.find((item) => item.id === gameId);
    if (!game) return;
    for (const term of getGameTerms(game)) {
      interestTerms.add(term);
    }
  };

  for (const gameId of wishlistIds) addGameTerms(gameId);
  for (const gameId of cartIds) addGameTerms(gameId);
  for (const gameId of recentlyViewedIds) addGameTerms(gameId);
  for (const keyword of normalizedClientProfile.topKeywords) {
    for (const term of extractInterestTerms(keyword)) {
      interestTerms.add(term);
    }
  }
  for (const name of normalizedClientProfile.recentlyViewedNames) {
    for (const term of extractInterestTerms(name)) {
      interestTerms.add(term);
    }
  }
  if (userId) {
    for (const order of state.orders[userId] || []) {
      if (normalizeOrderStatus(order.status) !== 'paid') continue;
      for (const item of order.items || []) {
        if (purchasedIds.has(item.id)) continue;
        const game = state.games.find(g => g.id === item.id);
        for (const genre of tags(game?.description || item.description || '')) {
          libraryGenres.set(genre, (libraryGenres.get(genre) || 0) + 1);
        }
        purchasedIds.add(item.id);
        addGameTerms(item.id);
      }
    }
  }

  return {
    userId,
    wishlistIds,
    cartIds,
    purchasedIds,
    feedback,
    libraryGenres,
    recentlyViewedIds,
    interestTerms,
    averagePrice: Number.isFinite(normalizedClientProfile.averagePrice) ? normalizedClientProfile.averagePrice : 0,
    checkoutCreatedCount: normalizedClientProfile.checkoutCreatedCount,
    hasSignals:
      Object.keys(feedback).length > 0 ||
      wishlistIds.size > 0 ||
      cartIds.size > 0 ||
      purchasedIds.size > 0 ||
      recentlyViewedIds.size > 0 ||
      interestTerms.size > 0 ||
      normalizedClientProfile.checkoutCreatedCount > 0,
  };
}

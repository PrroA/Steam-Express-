import type { Game } from '../../types/backend';
import type { Feedback } from '../recommendationFeedback';

export type ChatSource = {
  id: string;
  title: string;
  type: 'faq' | 'policy' | 'catalog' | 'order';
  score: number;
  gameId?: number;
  price?: string;
  image?: string;
  reason?: string;
  href?: string;
};

export function toPrice(value: string | number | undefined) {
  const parsed =
    typeof value === 'number'
      ? value
      : Number(String(value || '').replace(/[$,\s]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function money(value: string | number | undefined) {
  return `$${toPrice(value).toFixed(2)}`;
}

export function getGameLowestPrice(game: Game) {
  const variantPrices = (game.variants || []).filter(v => v.stock > 0).map(v => toPrice(v.price));
  return variantPrices.length > 0 ? Math.min(...variantPrices) : toPrice(game.price);
}

export function getAvailableStock(game: Game) {
  return (game.variants || []).reduce((sum, variant) => sum + Math.max(0, Number(variant.stock) || 0), 0);
}

export function createCatalogSource(game: Game, index: number, reason?: string): ChatSource {
  return {
    id: `catalog-game-${game.id}`,
    title: game.name,
    type: 'catalog',
    score: Math.max(1, 10 - index),
    gameId: game.id,
    price: money(getGameLowestPrice(game)),
    image: game.image,
    reason,
    href: `/game/${game.id}`,
  };
}

function normalizeForMatch(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
}

function getNameTokens(name: string) {
  return normalizeForMatch(name)
    .split(/\s+/)
    .filter((token) => token.length >= 2 && token !== 'the');
}

function isGameMentioned(game: Game, message: string) {
  const normalizedMessage = normalizeForMatch(message);
  const normalizedName = normalizeForMatch(game.name);
  if (normalizedMessage.includes(normalizedName)) return true;

  const tokens = getNameTokens(game.name);
  if (tokens.length === 0) return false;
  const requiredMatches = Math.min(tokens.length, 2);
  return tokens.filter((token) => normalizedMessage.includes(token)).length >= requiredMatches;
}

export function findMentionedGames(games: Game[], message: string) {
  return games.filter((game) => game.isActive !== false && isGameMentioned(game, message));
}

export function describeVariants(game: Game) {
  const available = (game.variants || []).filter((variant) => Number(variant.stock) > 0);
  if (available.length === 0) return '目前沒有可購買版本';
  return available
    .slice(0, 2)
    .map((variant) => `${variant.name} ${money(variant.price)}，庫存 ${variant.stock}`)
    .join('；');
}

export interface Exclusions {
  purchasedIds: ReadonlySet<number>;
  feedback: Feedback;
}

export function isExcluded(id: number, { purchasedIds, feedback }: Exclusions) {
  return purchasedIds.has(id) || feedback[id] === 'hide';
}

export function isCandidate(game: Game, profile: Exclusions, budget?: number | null) {
  return game.isActive !== false && !isExcluded(game.id, profile) && getAvailableStock(game) > 0 &&
    (budget == null || getGameLowestPrice(game) <= budget);
}

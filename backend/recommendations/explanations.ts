import type { AppState, Game, JwtUser } from '../../types/backend';
import { tags } from '../planner';
import { beginnerAdvice } from '../gameKnowledge';
import { getAvailableStock, getGameLowestPrice, money } from './catalog';
import { buildPersonalizationProfile, getGameTerms, type PersonalizationProfile } from './preferences';
import { extractBudget, type ProductSearchIntent } from './criteria';

import { likedReason } from '../recommendationFeedback';

export function getPersonalizedReasons(game: Game, profile: PersonalizationProfile | null) {
  const reasons: string[] = [];
  if (!profile?.hasSignals) return reasons;

  if (profile.feedback[game.id] === 'like') reasons.push(likedReason);
  const shared = tags(game.description || '').filter(genre => profile.libraryGenres.has(genre));
  if (shared.length) reasons.push('和你遊戲庫中的作品一樣，有' + shared.slice(0, 2).join('、') + '元素');
  if (profile.wishlistIds.has(game.id)) reasons.push('在你的願望清單裡');
  if (profile.cartIds.has(game.id)) reasons.push('你已經放進購物車');
  if (!profile.wishlistIds.has(game.id) && !profile.cartIds.has(game.id) && profile.recentlyViewedIds.has(game.id)) {
    reasons.push('你最近看過這款商品');
  }

  const overlap = getGameTerms(game).filter((term) => profile.interestTerms.has(term)).length;
  if (
    !profile.wishlistIds.has(game.id) &&
    !profile.cartIds.has(game.id) &&
    !profile.recentlyViewedIds.has(game.id) &&
    overlap > 0
  ) {
    reasons.push('和你關注過的商品相近');
  }
  if (profile.averagePrice > 0 && reasons.length < 2) {
    const price = getGameLowestPrice(game);
    const closeness = Math.max(0, 1 - Math.abs(price - profile.averagePrice) / Math.max(1, profile.averagePrice));
    if (closeness > 0.6) reasons.push('價格接近你最近關注的區間');
  }
  if (profile.checkoutCreatedCount > 0 && reasons.length < 2) {
    reasons.push('適合接續你最近的結帳流程');
  }

  return reasons;
}

export function buildSearchReason(game: Game, intent: ProductSearchIntent, profile: PersonalizationProfile | null) {
  if (intent.labels.includes('輕鬆入門')) return beginnerAdvice(game);
  const reasons: string[] = [];
  const price = getGameLowestPrice(game);
  const stock = getAvailableStock(game);
  const gameText = `${game.name} ${game.description || ''}`.toLowerCase();

  if (intent.budgetMax !== null && price <= intent.budgetMax) {
    reasons.push(`符合預算，最低版本約 ${money(price)}`);
  }

  const matchedLabels = intent.labels.filter((label) => {
    if (label.includes('RPG')) return /rpg|fantasy|magical/i.test(gameText);
    if (label.includes('開放')) return /open|world|adventure/i.test(gameText);
    if (label.includes('劇情')) return /legendary|experience|survival/i.test(gameText);
    if (label.includes('輕鬆')) return /magical|experience|adventure/i.test(gameText);
    if (label.includes('恐怖')) return /horror|survival/i.test(gameText);
    return false;
  });
  if (matchedLabels.length > 0) reasons.push(`符合「${matchedLabels.slice(0, 2).join('、')}」`);

  if (stock > 0) reasons.push(`目前還有 ${stock} 件可選版本`);

  const personalReason = getPersonalizedReasons(game, profile)[0];
  if (personalReason) reasons.push(personalReason);

  return reasons.slice(0, 3).join('，') || '和你的搜尋條件最接近';
}

export function buildDecisionReasons({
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
  const reasons: string[] = [];

  if (budget !== null) {
    if (price <= budget) {
      reasons.push(`符合 $${budget.toFixed(2)} 內的預算`);
    } else {
      reasons.push(`超出預算，但可當作加價選項`);
    }
  }

  const matchedTerms = decisionTerms.filter((term) => gameText.includes(term));
  if (matchedTerms.length > 0) {
    reasons.push(`符合你提到的 ${matchedTerms.slice(0, 2).join('、')} 偏好`);
  }

  if (stock > 0) {
    reasons.push(`目前還有 ${stock} 件可選版本`);
  } else {
    reasons.push('目前沒有可購買庫存');
  }

  const personalReasons = getPersonalizedReasons(game, profile);
  if (personalReasons.length > 0) reasons.push(personalReasons[0]);

  return reasons;
}

export function describeFit(game: Game, message: string, profile: PersonalizationProfile | null) {
  if (/新手|入門/.test(message)) return beginnerAdvice(game);
  const gameText = `${game.name} ${game.description || ''}`.toLowerCase();
  const hints: string[] = [];

  if (/rpg|fantasy|角色|奇幻|魔幻/i.test(message) && /rpg|fantasy/i.test(gameText)) {
    hints.push('符合 RPG / 奇幻偏好');
  }
  if (/開放世界|探索|open[-\s]?world/i.test(message) && /open|world|adventure/i.test(gameText)) {
    hints.push('適合想探索大地圖');
  }
  if (/劇情|故事|story/i.test(message) && /legendary|experience|survival/i.test(gameText)) {
    hints.push('比較偏沉浸與劇情體驗');
  }
  if (/恐怖|生存|horror|survival/i.test(message) && /horror|survival/i.test(gameText)) {
    hints.push('符合恐怖或生存取向');
  }

  const personalReasons = getPersonalizedReasons(game, profile);
  hints.push(...personalReasons.slice(0, 1));

  if (hints.length > 0) return hints.slice(0, 2).join('，');
  if (/rpg|fantasy|adventure/i.test(gameText)) return '適合想玩角色扮演或冒險的人';
  return '適合想先從價格與庫存穩定的商品開始';
}

export function describeTradeoff(game: Game, message: string) {
  const price = getGameLowestPrice(game);
  const stock = getAvailableStock(game);
  const budget = extractBudget(message);

  if (budget !== null && price > budget) return `最低價格超出 $${budget.toFixed(2)} 預算`;
  if (stock <= 0) return '目前沒有可購買庫存';
  if (stock < 10) return '庫存較少，想買要盡快決定';
  if (price >= 50) return '價格較高，適合確定喜歡再入手';
  return '整體風險低，但特色可能沒有那麼明確';
}

export function describeLibrary(state: AppState, user: JwtUser | null) {
  if (!user) return '登入後就能依照你的遊戲庫推薦。';
  const { purchasedIds, libraryGenres } = buildPersonalizationProfile(state, user.id);
  if (!purchasedIds.size) return '你的遊戲庫還是空的，先從商店裡挑選。';
  const genres = [...libraryGenres].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name);
  return genres.length
    ? '你的遊戲庫裡有「' + genres.join('、') + '」類型的作品，這次會略過已擁有的遊戲。'
    : '這次已略過你遊戲庫中的作品。';
}

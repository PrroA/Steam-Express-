import type { AppState, Game, JwtUser } from '../../types/backend';
import { beginnerAdvice, beginnerScore } from '../gameKnowledge';
import { hybridBonus, hybridMatch, matchesPlayStyle } from '../hybridSearch';
import { matchesPreferences, shoppingPreferences } from '../shoppingConversation';
import {
  createCatalogSource, describeVariants, findMentionedGames, getAvailableStock,
  getGameLowestPrice, isCandidate, money, type ChatSource,
} from './catalog';
import { extractBudget, extractDecisionTerms, extractProductSearchIntent } from './criteria';
import { buildPersonalizationProfile, type ClientPreferenceProfile } from './preferences';
import { rankRecommendations, scoreGameForSearch, scoreGameForDecision } from './ranking';
import {
  buildSearchReason, buildDecisionReasons, describeFit, describeTradeoff, getPersonalizedReasons,
} from './explanations';

export type RecommendationResult = {
  reply: string;
  sources: ChatSource[];
  contextText: string;
  personalized: boolean;
};
type ProductDecisionResult = RecommendationResult & {
  topPick?: Game;
};
type ProductComparisonRow = {
  gameId: number;
  name: string;
  price: string;
  stock: number;
  fit: string;
  tradeoff: string;
  href: string;
};
type ProductComparisonResult = RecommendationResult & {
  comparison: ProductComparisonRow[];
};

export function buildProductSearch(
  state: AppState,
  message: string,
  user: JwtUser | null,
  clientProfile?: ClientPreferenceProfile,
  scores?: Map<number, number>,
  candidates?: ReadonlyMap<number, number>
): RecommendationResult {
  const intent = extractProductSearchIntent(message);
  const profile = buildPersonalizationProfile(state, user?.id ?? null, clientProfile);
  const activeGames = state.games.filter(game => isCandidate(game, profile, intent.budgetMax) &&
    matchesPlayStyle(game, message, scores) &&
    (!candidates || candidates.has(game.id)) &&
    (!intent.avoidTerms.length || !/恐怖|horror/i.test(game.name + ' ' + game.description)));
  const ranked = activeGames
    .map(game => {
      const { bonus, reasons } = hybridMatch(game, message, scores);
      return { game, reasons, score: scoreGameForSearch(game, intent, profile) + bonus };
    })
    .sort((a, b) => b.score - a.score || getGameLowestPrice(a.game) - getGameLowestPrice(b.game));

  const picks = ranked.slice(0, 2).map(({ game, reasons }) => ({
    game, reason: reasons.length ? reasons.join('，') : buildSearchReason(game, intent, profile),
  }));
  const sources = picks.map(({ game, reason }, index) => createCatalogSource(game, index, reason));

  if (picks.length === 0) {
    return {
      reply: '目前沒有找到很接近的商品。你可以換成類型、預算或遊玩風格來問，例如「想找 30 美金以下的 RPG」。',
      sources: [],
      contextText: '沒有符合搜尋條件的商品。',
      personalized: Boolean(profile?.hasSignals),
    };
  }

  const conditionText = [
    intent.budgetLabel ? `預算條件：${intent.budgetLabel}` : '',
    intent.labels.length > 0 ? `偏好：${intent.labels.join('、')}` : '',
    intent.avoidTerms.length > 0 ? '已避開不想要的類型' : '',
    profile?.hasSignals ? '也參考你的願望清單、購物車或訂單紀錄' : '',
  ]
    .filter(Boolean)
    .join('；');

  const lines = picks.map(({ game, reason }, index) => {
    return `${index + 1}. ${game.name} - ${money(getGameLowestPrice(game))}，${reason}`;
  });

  const reply = [
    conditionText ? `我依照「${conditionText}」幫你篩出這幾款：` : '我先依照你的描述幫你篩出這幾款：',
    ...lines,
    '可以點商品卡片看詳情；如果你想再縮小範圍，可以補上預算、遊玩時長或想避開的類型。',
  ].join('\n');

  return {
    reply,
    sources,
    contextText: reply,
    personalized: Boolean(profile?.hasSignals),
  };
}

export function buildProductDecision(
  state: AppState,
  message: string,
  user: JwtUser | null,
  clientProfile?: ClientPreferenceProfile,
  scores?: Map<number, number>
): ProductDecisionResult {
  const budget = extractBudget(message);
  const preferences = shoppingPreferences(message);
  const profile = buildPersonalizationProfile(state, user?.id ?? null, clientProfile);
  const activeGames = state.games.filter(game =>
    isCandidate(game, profile, budget) && matchesPlayStyle(game, message, scores) && matchesPreferences(game, preferences));
  const { labels, terms } = extractDecisionTerms(message);

  const ranked = activeGames
    .map((game) => ({
      game,
      score: scoreGameForDecision({ game, budget, decisionTerms: terms, profile }) +
        hybridBonus(game, message, scores) +
        (/新手|入門/.test(message) ? beginnerScore(game) : 0),
    }))
    .sort((a, b) => b.score - a.score || getGameLowestPrice(a.game) - getGameLowestPrice(b.game));

  const picks = ranked.slice(0, 3).map((item) => item.game);
  const sources: ChatSource[] = picks
    .slice(0, 2)
    .map((game, index) =>
      createCatalogSource(game, index, index === 0 ? '最符合這次的預算與偏好' : '可當作替代選項比較')
    );

  if (picks.length === 0) {
    return {
      reply: '目前沒有可比較的商品。你可以先回到商店看看是否有上架中的遊戲，或告訴我想玩的類型，我再幫你縮小選擇。',
      sources,
      contextText: '目前沒有可比較的商品。',
      personalized: Boolean(profile?.hasSignals),
    };
  }

  const topPick = picks[0];
  const preferenceText = [
    budget !== null ? `預算 $${budget.toFixed(2)}` : '',
    labels.length > 0 ? `偏好 ${labels.join('、')}` : '',
    profile?.hasSignals ? '參考你的願望清單、購物車或購買紀錄' : '',
  ]
    .filter(Boolean)
    .join('，');

  const lines = picks.map((game, index) => {
    const reasons = buildDecisionReasons({ game, budget, decisionTerms: terms, profile });
    if (/新手|入門/.test(message)) reasons.unshift(beginnerAdvice(game));
    return `${index + 1}. ${game.name} - 最低 ${money(getGameLowestPrice(game))}。${reasons.slice(0, 3).join('、')}。`;
  });

  const reply = [
    preferenceText
      ? `我會用「${preferenceText}」來幫你比較。`
      : '我先用價格、庫存和商品內容幫你做比較。',
    `首選是 ${topPick.name}，因為它在你的條件下整體最穩。`,
    ...lines,
    `如果你現在要直接買，我會先選 ${topPick.name}；如果你想要更精準，可以再告訴我你偏好劇情、戰鬥、開放世界或恐怖生存。`,
  ].join('\n');

  return {
    reply,
    sources,
    contextText: reply,
    personalized: Boolean(profile?.hasSignals),
    topPick,
  };
}

export function buildProductComparison(
  state: AppState,
  message: string,
  user: JwtUser | null,
  clientProfile?: ClientPreferenceProfile,
  candidates?: Game[]
): ProductComparisonResult {
  const mentionedGames = candidates ?? findMentionedGames(state.games, message).slice(0, 3);
  const { terms } = extractDecisionTerms(message);
  const budget = extractBudget(message);
  const profile = buildPersonalizationProfile(state, user?.id ?? null, clientProfile);
  const ranked = [...mentionedGames].sort(
    (a, b) =>
      (/新手|入門/.test(message) ? beginnerScore(b) - beginnerScore(a) : 0) ||
      scoreGameForDecision({ game: b, budget, decisionTerms: terms, profile }) -
        scoreGameForDecision({ game: a, budget, decisionTerms: terms, profile }) ||
      getGameLowestPrice(a) - getGameLowestPrice(b)
  );
  const topPick = ranked[0];
  const comparison: ProductComparisonRow[] = ranked.map((game) => ({
    gameId: game.id,
    name: game.name,
    price: money(getGameLowestPrice(game)),
    stock: getAvailableStock(game),
    fit: describeFit(game, message, profile),
    tradeoff: describeTradeoff(game, message),
    href: `/game/${game.id}`,
  }));
  const sources = ranked
    .slice(0, 2)
    .map((game, index) => createCatalogSource(game, index, index === 0 ? '比較後的優先選擇' : '比較用候選商品'));

  if (!topPick) {
    return {
      reply: '我目前沒有找到足夠的商品可以比較。你可以直接輸入兩款商品名稱，例如「Elden Ring 跟 The Witcher 3 比較」。',
      sources: [],
      contextText: '沒有找到足夠商品可以比較。',
      personalized: Boolean(profile?.hasSignals),
      comparison: [],
    };
  }

  const lines = comparison.map(
    (row) => `${row.name}：${row.price}，庫存 ${row.stock}，適合點：${row.fit}，取捨：${row.tradeoff}`
  );
  const reply = [
    `我會先選 ${topPick.name}。`,
    '比較下來它在你這次提到的條件裡比較平衡；下面是重點差異：',
    ...lines,
    `如果你想快速下決定，先看 ${topPick.name}；如果你更在意價格、劇情或挑戰性，可以再告訴我，我會重新排序。`,
  ].join('\n');

  return {
    reply,
    sources,
    contextText: reply,
    personalized: Boolean(profile?.hasSignals),
    comparison,
  };
}

export function buildRecommendation(
  state: AppState,
  message: string,
  user: JwtUser | null,
  clientProfile?: ClientPreferenceProfile,
  scores?: Map<number, number>
): RecommendationResult {
  const cheapIntent = /(便宜|低價|預算|cheap|price)/i.test(message);
  const stockIntent = /(庫存|現貨|stock)/i.test(message);
  const profile = buildPersonalizationProfile(state, user?.id ?? null, clientProfile);
  const ranked = rankRecommendations(state.games, message, profile, scores);
  const picks = ranked.slice(0, 2);
  const sources: ChatSource[] = picks
    .slice(0, 2)
    .map((game, index) => createCatalogSource(game, index, index === 0 ? '優先推薦' : '也值得看看'));

  if (picks.length === 0) {
    return {
      reply: '目前沒有符合條件的新遊戲。可以換個類型或調整預算。',
      sources,
      contextText: '目前沒有可推薦商品。',
      personalized: Boolean(profile?.hasSignals),
    };
  }

  const intro =
    profile?.hasSignals
      ? '依照你的偏好，這幾款值得看看：'
      : cheapIntent
        ? '如果你想先用低預算入手，我會優先看價格和庫存：'
        : stockIntent
          ? '如果你想找目前比較好買到的商品，我會優先看庫存：'
          : user
            ? '目前還沒有足夠的個人偏好資料，我先依照價格和庫存推薦這幾款：'
            : '我會先推薦這幾款比較適合從商店開始逛的遊戲：';

  const lineDetails = picks.map((game, index) => {
    const stock = getAvailableStock(game);
    const stockText = stock > 0 ? `目前可購買庫存約 ${stock} 件` : '目前庫存偏少';
    const reasons = [...hybridMatch(game, message, scores).reasons, ...getPersonalizedReasons(game, profile)];
    if (/新手|入門/.test(message)) reasons.unshift(beginnerAdvice(game));
    const reasonText = reasons.length > 0 ? `推薦原因：${reasons.join('、')}。` : '';
    return {
      replyLine: `${index + 1}. ${game.name}，最低 ${money(getGameLowestPrice(game))}，${stockText}。${reasonText}${describeVariants(game)}`,
      contextLine: `${index + 1}. ${game.name}；最低價格 ${money(getGameLowestPrice(game))}；${stockText}；${reasonText || '推薦原因：價格、庫存與商品資料符合詢問。'}版本：${describeVariants(game)}`,
    };
  });

  return {
    reply: `${intro}\n${lineDetails.map((item) => item.replyLine).join('\n')}\n\n想讓推薦更貼近你，可以先把喜歡的商品加入願望清單，或把考慮中的版本放進購物車。`,
    sources,
    contextText: `${intro}\n${lineDetails.map((item) => item.contextLine).join('\n')}`,
    personalized: Boolean(profile?.hasSignals),
  };
}

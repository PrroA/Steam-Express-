import { clarify, greetingPrompt, smallTalk, validGreeting, variedLine, vague } from '../dialogue';
import { createChatStream, streamAnswer, type ChatStream } from '../chatStream';
import { selectCatalogTool } from '../catalogTools';
import { browserScores } from '../browserSearch';
import { purchaseConflict } from '../digitalPurchase';
import {
  createCatalogSource, describeVariants, findMentionedGames, getAvailableStock, getGameLowestPrice,
  isCandidate, money, toPrice, type ChatSource,
} from '../recommendations/catalog';
import { extractBudget, extractProductSearchIntent } from '../recommendations/criteria';
import { buildPersonalizationProfile, hasClientPreferenceSignals, type ClientPreferenceProfile } from '../recommendations/preferences';
import { describeLibrary } from '../recommendations/explanations';
import { scoreGameForSearch } from '../recommendations/ranking';
import {
  buildProductSearch, buildProductComparison, buildProductDecision, buildRecommendation, type RecommendationResult,
} from '../recommendations/products';
import { classifyChatIntent, wantsLibraryRecommendations, wantsWishlistAction, wantsCompareAction, wantsCartAction, wantsCheckoutPrepAction } from '../chatIntent';
import { matchesPreferences, parseFollowUp, readContext, refineShopping, shoppingPreferences } from '../shoppingConversation';
import { beginnerAdvice, guideText } from '../gameKnowledge';
import jwt from 'jsonwebtoken';
import type { Request, Response } from 'express';
import type { RouteDeps } from './types';
import type { CartItem, Game, GptReplyBody, JwtUser, Order } from '../../types/backend';
import { persistState, readAssistantMemory } from '../persistence';
import { detectMemory, parseMemory, proposeMemory, rememberedCriteria, type Memory } from '../assistantMemory';
import { loadChatView } from '../prismaChat';
import { semanticScores } from '../hybridSearch';
import { routeCatalogIntent } from '../semanticRouter';
import { InventoryConflict } from '../inventory';
import type { PrismaClient } from '@prisma/client';
import { retrieveRagContext } from '../rag';
import type { RagSearchResult } from '../rag';
import { getAiUsageEvents, getAiUsageSummary, recordAiUsage } from '../aiUsageLog';
import { isExpectedAiProviderFallback } from '../aiProviderError';
import { acceptModelReply, buildCustomerServiceFallbackReply, isCustomerServiceQuestion } from '../customerServiceReply';

type TypedRequest<TBody> = Request & { body: TBody };
type RequestWithRequestId = Request & { requestId?: string };
type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type RagDebugPayload = {
  retriever: 'local-hybrid';
  query: string;
  matches: Array<{
    id: string;
    title: string;
    type: string;
    score: number;
    scoreBreakdown?: RagSearchResult['scoreBreakdown'];
    metadata?: RagSearchResult['doc']['metadata'];
  }>;
};
type CartReviewItem = {
  gameId: number;
  name: string;
  quantity: number;
  variantName?: string;
  lineTotal: string;
  advice: string;
  href: string;
};
type CartReviewResult = {
  reply: string;
  grounded: boolean;
  sources: ChatSource[];
  cartReview: {
    total: string;
    itemCount: number;
    verdict: string;
    nextStep: string;
    items: CartReviewItem[];
  };
};
type OrderCareResult = {
  reply: string;
  sources: ChatSource[];
  orderCare: {
    orderId: string;
    shortId: string;
    status: string;
    total: string;
    items: string;
    primaryAction: string;
    nextStep: string;
    canRequestRefund: boolean;
    href: string;
  };
};
type ShoppingAgentStep = {
  id: string;
  title: string;
  status: 'done' | 'suggested' | 'blocked';
  detail: string;
  href?: string;
  gameId?: number;
};
type ShoppingAgentResult = RecommendationResult & {
  agentPlan: {
    goal: string;
    summary: string;
    nextHref?: string;
    steps: ShoppingAgentStep[];
  };
};
export { buildProductSearch };

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:7b-instruct';
const OPENAI_CHAT_MODEL = process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini';


async function queryOllama(messages: ChatMessage[], temperature = 0.4, timeout?: number): Promise<string | null> {
  try {
    const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      signal: timeout ? AbortSignal.timeout(timeout) : undefined,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages,
        stream: false,
        options: { temperature },
      }),
    });

    if (!response.ok) return null;
    const payload = (await response.json()) as { message?: { content?: string } };
    return payload?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

async function queryAssistant({
  stream,
  timeout,
  openaiClient,
  messages,
  temperature = 0.4,
}: {
  openaiClient: RouteDeps['openaiClient'];
  messages: ChatMessage[];
  temperature?: number;
  timeout?: number;
  stream?: ChatStream;
}): Promise<{ reply: string; provider: 'openai' | 'ollama' } | null> {
  if (process.env.NODE_ENV === 'test') return null;
  if (stream) return streamAnswer(stream, openaiClient, messages, temperature, {
    model: OPENAI_CHAT_MODEL, localModel: OLLAMA_MODEL, base: OLLAMA_BASE_URL, timeout,
  });
  if (openaiClient) {
    try {
      const completion = await openaiClient.chat.completions.create({
        model: OPENAI_CHAT_MODEL,
        temperature,
        messages,
      }, timeout ? { timeout, maxRetries: 0 } : undefined);
      const reply = completion.choices?.[0]?.message?.content?.trim();
      if (reply && acceptModelReply(reply)) return { reply, provider: 'openai' };
      if (reply) return null;
    } catch (error) {
      if (!isExpectedAiProviderFallback(error)) {
        const typedError = error as { message?: string };
        console.error('OpenAI completion failed:', typedError?.message || error);
      }
    }
  }

  const localReply = await queryOllama(messages, temperature, timeout);
  if (localReply && acceptModelReply(localReply)) return { reply: localReply, provider: 'ollama' };

  return null;
}

function getOptionalUser(req: Request, secretKey: string): JwtUser | null {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return null;

  try {
    const decoded = jwt.verify(token, secretKey) as JwtUser;
    if (typeof decoded.id !== 'number') return null;
    return decoded;
  } catch {
    return null;
  }
}


function getCartItemUnitPrice(item: CartItem) {
  if (item.variantId && item.variants) {
    const selectedVariant = item.variants.find((variant) => variant.id === item.variantId);
    if (selectedVariant) return toPrice(selectedVariant.price);
  }
  return getGameLowestPrice(item);
}

function addRecommendedGameToCart(
  state: RouteDeps['state'],
  user: JwtUser | null,
  game: Game | undefined
): ShoppingAgentStep {
  if (!user) {
    return {
      id: 'add-cart',
      title: '加入購物車',
      status: 'blocked',
      detail: '需要登入後才能替你把商品加入購物車。',
      href: '/login',
    };
  }

  if (!game) {
    return {
      id: 'add-cart',
      title: '加入購物車',
      status: 'blocked',
      detail: '目前沒有可加入購物車的推薦商品。',
    };
  }

  const selectedVariant = game.variants?.find(v => v.stock > 0 && toPrice(v.price) === getGameLowestPrice(game));
  if (Array.isArray(game.variants) && game.variants.length > 0 && !selectedVariant) {
    return {
      id: 'add-cart',
      title: '加入購物車',
      status: 'blocked',
      detail: `${game.name} 目前沒有可購買的庫存。`,
      href: `/game/${game.id}`,
      gameId: game.id,
    };
  }

  if (!state.carts[user.id]) state.carts[user.id] = [];
  const conflict = purchaseConflict(state.orders[user.id], [...state.carts[user.id], { id: game.id, quantity: 1 }]);
  if (conflict || (selectedVariant && selectedVariant.stock < 1)) {
    return {
      id: 'add-cart',
      title: '加入購物車',
      status: 'blocked',
      detail: conflict || '這個版本目前缺貨。',
      href: `/game/${game.id}`,
      gameId: game.id,
    };
  }

  state.carts[user.id].push({
    ...game,
    price: selectedVariant?.price || game.price,
    quantity: 1,
    variantId: selectedVariant?.id,
    variantName: selectedVariant?.name,
  });

  return {
    id: 'add-cart',
    title: '加入購物車',
    status: 'done',
    detail: selectedVariant
      ? `已把 ${game.name}（${selectedVariant.name}）加入購物車。`
      : `已把 ${game.name} 加入購物車。`,
    href: '/cart',
    gameId: game.id,
  };
}

function buildCheckoutPrepStep(
  user: JwtUser | null,
  game: Game | undefined,
  cartStep?: ShoppingAgentStep | null
): ShoppingAgentStep {
  if (!user) {
    return {
      id: 'checkout-prep',
      title: '準備結帳',
      status: 'blocked',
      detail: '需要登入後才能準備購物車與結帳資料。',
      href: '/login',
    };
  }

  if (!game) {
    return {
      id: 'checkout-prep',
      title: '準備結帳',
      status: 'blocked',
      detail: '目前沒有可結帳的推薦商品。',
    };
  }

  if (cartStep && cartStep.status === 'blocked') {
    return {
      id: 'checkout-prep',
      title: '準備結帳',
      status: 'blocked',
      detail: '商品尚未成功加入購物車，請先處理上一步。',
      href: cartStep.href,
      gameId: game.id,
    };
  }

  return {
    id: 'checkout-prep',
    title: '準備結帳',
    status: 'suggested',
    detail: `已準備好 ${game.name} 的購物車流程；請到購物車確認版本、數量與付款資料後再建立訂單。`,
    href: '/cart',
    gameId: game.id,
  };
}

function buildShoppingAgentPlan(
  state: RouteDeps['state'],
  message: string,
  user: JwtUser | null,
  clientProfile?: ClientPreferenceProfile
): ShoppingAgentResult {
  const decision = buildProductDecision(state, message, user, clientProfile);
  const pickedIds = decision.sources
    .map((source) => source.gameId)
    .filter((id): id is number => Number.isInteger(id))
    .slice(0, 3);
  const pickedGames = pickedIds
    .map((id) => state.games.find((game) => game.id === id))
    .filter((game): game is Game => Boolean(game));
  const topPick = decision.topPick || pickedGames[0];
  const compareIds = pickedGames.length >= 2 ? pickedGames.map((game) => game.id) : topPick ? [topPick.id] : [];
  const compareHref = compareIds.length >= 2 ? `/compare?ids=${compareIds.join(',')}` : undefined;
  const steps: ShoppingAgentStep[] = [
    {
      id: 'understand-goal',
      title: '理解需求',
      status: 'done',
      detail: '已把你的訊息拆成預算、類型偏好、是否要比較或收藏等條件。',
    },
    {
      id: 'rank-products',
      title: '篩選商品',
      status: decision.sources.length > 0 ? 'done' : 'blocked',
      detail:
        decision.sources.length > 0
          ? `已根據商品資料與你的偏好挑出 ${decision.sources.length} 個候選。`
          : '目前找不到足夠商品可以完成這個任務。',
    },
  ];

  if (topPick) {
    steps.push({
      id: 'top-pick',
      title: '選出主推薦',
      status: 'done',
      detail: `主推薦是 ${topPick.name}，最低價格 ${money(getGameLowestPrice(topPick))}，目前庫存 ${getAvailableStock(topPick)}。`,
      href: `/game/${topPick.id}`,
      gameId: topPick.id,
    });
  }

  if (wantsCompareAction(message)) {
    steps.push({
      id: 'open-compare',
      title: '建立比較清單',
      status: compareHref ? 'suggested' : 'blocked',
      detail: compareHref
        ? `已準備 ${compareIds.length} 款商品的比較頁，點擊後可看價格、庫存與 AI 比較摘要。`
        : '至少需要 2 款候選商品才能建立比較清單。',
      href: compareHref,
    });
  }

  let cartStep: ShoppingAgentStep | null = null;
  if (wantsCartAction(message)) {
    cartStep = addRecommendedGameToCart(state, user, topPick);
    steps.push(cartStep);
  }

  if (wantsCheckoutPrepAction(message)) {
    steps.push(buildCheckoutPrepStep(user, topPick, cartStep));
  }

  if (wantsWishlistAction(message)) {
    if (!user) {
      steps.push({
        id: 'save-wishlist',
        title: '加入願望清單',
        status: 'blocked',
        detail: '需要登入後才能替你寫入願望清單。',
        href: '/login',
      });
    } else if (topPick) {
      if (!state.wishlists[user.id]) state.wishlists[user.id] = [];
      const alreadySaved = state.wishlists[user.id].includes(topPick.id);
      if (!alreadySaved) {
        state.wishlists[user.id].push(topPick.id);
      }
      steps.push({
        id: 'save-wishlist',
        title: '加入願望清單',
        status: 'done',
        detail: alreadySaved ? `${topPick.name} 已經在你的願望清單。` : `已把 ${topPick.name} 加入你的願望清單。`,
        href: '/wishlist',
        gameId: topPick.id,
      });
    }
  }

  const nextHref =
    (wantsCheckoutPrepAction(message) || wantsCartAction(message)) && user
      ? '/cart'
      : compareHref || (topPick ? `/game/${topPick.id}` : undefined);
  const nextAction = wantsCheckoutPrepAction(message)
    ? '下一步請到購物車確認版本、數量與付款資料；我不會自動替你建立訂單。'
    : compareHref
      ? '下一步建議打開比較頁確認差異。'
      : topPick
        ? `下一步建議查看 ${topPick.name} 的版本與庫存。`
        : '下一步建議換一組更明確的預算或遊戲類型。';
  const summary = topPick
    ? `依照你的需求，我最推薦  ${topPick.name}。`
    : '我已嘗試執行購物助理流程，但目前沒有足夠商品可推薦。';

  return {
    reply: [summary, decision.reply, nextAction].join('\n\n'),
    sources: decision.sources,
    contextText: decision.contextText,
    personalized: decision.personalized,
    agentPlan: {
      goal: message,
      summary,
      nextHref,
      steps,
    },
  };
}

async function polishRecommendationReply({
  stream,
  openaiClient,
  message,
  recommendation,
}: {
  openaiClient: RouteDeps['openaiClient'];
  message: string;
  recommendation: RecommendationResult;
  stream?: ChatStream;
}) {
  if (!recommendation.sources.length) return null;
  const result = await queryAssistant({
    stream,
    openaiClient,
    temperature: 0.35,
    messages: [
      {
        role: 'system',
        content:
          '你是遊戲商城的 AI 選品顧問。請用自然繁體中文回覆，像真人客服在推薦商品。只能根據提供的候選商品與原因回答，不要捏造評分、折扣或不存在的特色。不要出現 API、server、token、模型、provider 等工程字眼。回覆 3 到 6 句，可用條列但不要太機械。',
      },
      {
        role: 'user',
        content: `使用者問題：${message}\n\n候選商品與推薦理由：\n${recommendation.contextText}\n\n請把以上內容整理成自然、有選品感的推薦回覆。`,
      },
    ],
  });

  return result;
}

function statusLabel(status: Order['status']) {
  const labels: Record<Order['status'], string> = {
    pending: '待付款',
    payment_failed: '付款未成功',
    paid: '付款完成',
    cancelled: '已取消',
    refunded: '已退款',
  };
  return labels[status] || '處理中';
}


function formatOrderDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function summarizeItems(items: CartItem[]) {
  return items
    .slice(0, 2)
    .map((item) => `${item.name}${item.variantName ? `（${item.variantName}）` : ''} x${item.quantity || 1}`)
    .join('、');
}

function buildOrderStatusReply(orders: Order[]) {
  if (orders.length === 0) {
    return {
      reply: '目前還沒有看到你的訂單。你可以先到商店選商品加入購物車，結帳後就會出現在訂單中心。',
      sources: [] as ChatSource[],
    };
  }

  const latest = [...orders].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 3);
  const lines = latest.map((order, index) => {
    const shortId = order.id.slice(-6);
    const itemText = summarizeItems(order.items) || `${order.items.length} 件商品`;
    const actionHint =
      order.status === 'pending'
        ? '可以回到訂單詳情繼續付款。'
        : order.status === 'payment_failed'
          ? '可以在訂單詳情重新付款。'
          : order.status === 'paid'
            ? '可到我的遊戲庫查看。'
            : '';

    return `${index + 1}. 訂單 ${shortId}：${statusLabel(order.status)}，金額 ${money(order.total)}，${formatOrderDate(order.date)} 建立。${itemText}。${actionHint}`;
  });

  return {
    reply: `我幫你整理最近的訂單狀態：\n${lines.join('\n')}`,
    sources: latest.slice(0, 2).map((order, index) => ({
      id: order.id,
      title: `訂單 ${order.id.slice(-6)}`,
      type: 'order' as const,
      score: 10 - index,
    })),
  };
}

function getCartItemAdvice(item: CartItem, lineTotal: number, total: number) {
  const gameText = `${item.name} ${item.description || ''}`.toLowerCase();
  if (total > 80 && lineTotal >= total * 0.45) {
    return '這款佔總金額比較高，結帳前可以先確認是不是最想玩的。';
  }
  if (/rpg|fantasy|adventure/i.test(gameText)) {
    return '適合保留，這類型通常遊玩時間較長。';
  }
  if (/horror|survival/i.test(gameText)) {
    return '比較吃個人口味，如果還不確定可以先放願望清單。';
  }
  return '可以保留作為候選，結帳前再和其他商品比較一次。';
}

function buildCartReview(cart: CartItem[]): CartReviewResult {
  if (cart.length === 0) {
    return {
      reply: '你的購物車目前是空的。可以先挑 1 到 2 款想玩的遊戲加入購物車，我再幫你看總價和取捨。',
      grounded: true,
      sources: [],
      cartReview: {
        total: '$0.00',
        itemCount: 0,
        verdict: '購物車目前沒有商品',
        nextStep: '先回到商店挑選商品',
        items: [],
      },
    };
  }

  const itemRows = cart.map((item) => {
    const quantity = Math.max(1, Number(item.quantity) || 1);
    const lineTotal = getCartItemUnitPrice(item) * quantity;
    return { item, quantity, lineTotal };
  });
  const total = itemRows.reduce((sum, row) => sum + row.lineTotal, 0);
  const itemCount = itemRows.reduce((sum, row) => sum + row.quantity, 0);
  const sortedRows = [...itemRows].sort((a, b) => b.lineTotal - a.lineTotal);
  const largest = sortedRows[0];
  const verdict =
    total >= 90
      ? '總價偏高，建議先保留最想玩的 1 到 2 款。'
      : total >= 50
        ? '內容夠完整，結帳前可以再確認是否都會近期玩。'
        : '總價不高，確認商品版本後就可以結帳。';
  const nextStep =
    total >= 90 && largest
      ? `如果想壓低預算，可以先確認 ${largest.item.name} 是否現在就要買。`
      : '如果內容都確認了，可以前往結帳建立訂單。';
  const items: CartReviewItem[] = sortedRows.slice(0, 3).map(({ item, quantity, lineTotal }) => ({
    gameId: item.id,
    name: item.name,
    quantity,
    variantName: item.variantName,
    lineTotal: money(lineTotal),
    advice: getCartItemAdvice(item, lineTotal, total),
    href: `/game/${item.id}`,
  }));
  const sources = sortedRows
    .slice(0, 2)
    .map(({ item }, index) => createCatalogSource(item, index, index === 0 ? '購物車中金額最高的商品' : '購物車中的候選商品'));
  const itemLines = items.map(
    (item) => `${item.name}${item.variantName ? `（${item.variantName}）` : ''} x${item.quantity}：${item.lineTotal}，${item.advice}`
  );

  return {
    reply: [`我幫你看了一下購物車，目前共 ${itemCount} 件，總計 ${money(total)}。`, verdict, ...itemLines, nextStep].join(
      '\n'
    ),
    grounded: true,
    sources,
    cartReview: {
      total: money(total),
      itemCount,
      verdict,
      nextStep,
      items,
    },
  };
}

function getLatestOrder(orders: Order[]) {
  return [...orders].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
}

function getOrderCareAction(order: Order) {
  if (order.status === 'pending') {
    return {
      primaryAction: '前往付款',
      nextStep: '這筆訂單還沒付款完成，可以回到訂單詳情繼續付款。',
      canRequestRefund: false,
    };
  }
  if (order.status === 'payment_failed') {
    return {
      primaryAction: '重新付款',
      nextStep: '付款上次沒有成功，建議回到訂單詳情重新付款，或改用快速付款完成流程。',
      canRequestRefund: false,
    };
  }
  if (order.status === 'paid') {
    return {
      primaryAction: '查看訂單',
      nextStep: '付款已完成，遊戲已加入「我的遊戲庫」。',
      canRequestRefund: true,
    };
  }
  if (order.status === 'refunded') {
    return {
      primaryAction: '查看退款',
      nextStep: '退款已完成，遊戲已從遊戲庫移除。',
      canRequestRefund: false,
    };
  }
  if (order.status === 'cancelled') {
    return {
      primaryAction: '查看訂單',
      nextStep: '這筆訂單已取消。如果還想購買，可以回商店重新加入購物車。',
      canRequestRefund: false,
    };
  }
  return {
    primaryAction: '查看訂單',
    nextStep: '可以到訂單詳情查看目前狀態。',
    canRequestRefund: false,
  };
}

function buildOrderCare(orders: Order[]): OrderCareResult | null {
  const latest = getLatestOrder(orders);
  if (!latest) return null;

  const action = getOrderCareAction(latest);
  const shortId = latest.id.slice(-6);
  const items = summarizeItems(latest.items) || `${latest.items.length} 件商品`;
  const href = `/orders/${latest.id}`;

  return {
    reply: [
      `我先看最近一筆訂單 ${shortId}。`,
      `目前是「${statusLabel(latest.status)}」，金額 ${money(latest.total)}。`,
      action.nextStep,
      action.canRequestRefund ? '如果你想退款，可以從訂單詳情進去申請；我不會直接替你操作退款。' : '目前這個狀態不需要走退款流程。',
    ].join('\n'),
    sources: [
      {
        id: latest.id,
        title: `訂單 ${shortId}`,
        type: 'order' as const,
        score: 10,
      },
    ],
    orderCare: {
      orderId: latest.id,
      shortId,
      status: statusLabel(latest.status),
      total: money(latest.total),
      items,
      primaryAction: action.primaryAction,
      nextStep: action.nextStep,
      canRequestRefund: action.canRequestRefund,
      href,
    },
  };
}

function buildSystemPrompt(grounded: boolean) {
  const base =
    '你是 Steam Practice 商城的客服助理。請用自然繁體中文回答一般使用者，不要出現 API、server、token、PaymentIntent、500 等工程字眼。不要替使用者執行付款、退款、取消訂單或修改資料，只能說明下一步。';

  if (!grounded) {
    return `${base} 如果問題不在商城客服範圍，請簡短引導回商品、購物車、付款、訂單、退款、遊戲庫、帳號或願望清單。`;
  }

  return `${base} 請只根據提供的商城資料回答；如果資料不足，請說明可以到商店頁或訂單中心確認。回答控制在 4 到 8 句。`;
}

function shouldIncludeRagDebug(req: Request) {
  const debug = req.query?.debug;
  const requested = debug === '1' || debug === 'true';
  const allowed = process.env.NODE_ENV !== 'production' || process.env.ENABLE_RAG_DEBUG === 'true';
  return requested && allowed;
}

function buildRagDebug(query: string, matches: RagSearchResult[] = []): RagDebugPayload {
  return {
    retriever: 'local-hybrid',
    query,
    matches: matches.map((item) => ({
      id: item.doc.id,
      title: item.doc.title,
      type: item.doc.type,
      score: item.score,
      scoreBreakdown: item.scoreBreakdown,
      metadata: item.doc.metadata,
    })),
  };
}

export function registerChatRoutes({ app, state, openaiClient, secretKey, authenticate, isAdmin }: RouteDeps, db?: PrismaClient) {
  app.get('/admin/ai-usage', authenticate, isAdmin, (req: Request, res: Response) => {
    const limit = Number(req.query?.limit || 30);
    return res.json({
      summary: getAiUsageSummary(),
      events: getAiUsageEvents(limit),
    });
  });

  const shared = state;
  app.post(['/chat/rag', '/chat/rag/stream'], (req, res, next) => {
    if (db && req.headers.authorization) return authenticate(req, res, next);
    next();
  }, async (req: TypedRequest<GptReplyBody>, res: Response) => {
    let message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      return res.status(400).json({ error: '請輸入想詢問的內容。' });
    }

    const user = db ? (req as Request & { user?: JwtUser }).user ?? null : getOptionalUser(req, secretKey);
    const view = db ? await loadChatView(db, user?.id).catch(() => null) : undefined;
    if (view === null) return res.status(503).json({ error: '暫時無法查詢商城資料，請稍後再試。' });
    const state = view?.state ?? shared;
    async function saveActions(steps: ShoppingAgentStep[]) {
      if (!steps.some(step => step.status === 'done' && ['add-cart', 'save-wishlist'].includes(step.id))) return true;
      try {
        if (view) await view.saveActions();
        else persistState(state);
        return true;
      } catch (error) {
        const conflict = error instanceof InventoryConflict;
        res.status(conflict ? 409 : 503).json({ error: conflict ? error.message : '暫時無法儲存，請稍後再試。' });
        return false;
      }
    }
    const startedAt = Date.now();
    const stream = req.path.endsWith('/stream') || req.get('accept') === 'text/event-stream'
      ? createChatStream(res) : undefined;
    if (res.destroyed) return;
    const originalJson = res.json.bind(res);
    res.json = ((payload: unknown) => {
      if (res.statusCode < 400 && payload && typeof payload === 'object') {
        const body = payload as {
          mode?: string;
          grounded?: boolean;
          provider?: string | null;
          sources?: unknown[];
          agentPlan?: { steps?: unknown[] };
        };
        recordAiUsage({
          requestId: (req as RequestWithRequestId).requestId || 'unknown',
          userId: user?.id ?? null,
          mode: body.mode,
          grounded: body.grounded,
          provider: body.provider || null,
          sourceCount: Array.isArray(body.sources) ? body.sources.length : 0,
          agentActionCount: Array.isArray(body.agentPlan?.steps) ? body.agentPlan.steps.length : 0,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          message,
        });
      }
      return stream ? stream.finish(payload) : originalJson(payload);
    }) as typeof res.json;
    const clientProfile = req.body?.clientProfile;
    const hasClientSignals = hasClientPreferenceSignals(clientProfile);
    const debugEnabled = shouldIncludeRagDebug(req);

    const previous = readContext(req.body?.shoppingContext);
    const text = message.replace(/[。！!？?~～.]+$/, '').trim();
    const kind = smallTalk(text);
    if (kind) {
      const last = req.body.dialogue?.lastReply;
      const generated = kind === 'hello' || kind === 'thanks' || kind === 'bye'
        ? await queryAssistant({ stream, openaiClient, temperature: 0.85, timeout: 2500, messages: [
            { role: 'system', content: greetingPrompt },
            { role: 'user', content: text },
          ] }) : null;
      const useModel = generated && validGreeting(generated.reply, last);
      return res.json({
        reply: useModel ? generated.reply : variedLine(kind, last),
        provider: useModel ? generated.provider : undefined,
        mode: 'small-talk', grounded: false, sources: [],
        shoppingContext: kind === 'bye' || kind === 'decline' ? undefined : previous,
      });
    }
    let savedPreference: ReturnType<typeof parseMemory> | undefined;
    if (vague.test(text) && user && user.username !== 'demo_user') {
      try {
        savedPreference = parseMemory(db ? await db.assistantMemory.findUnique({ where: { userId: user.id } })
          : readAssistantMemory(user.id));
      } catch { savedPreference = null; }
      if (savedPreference) message = '推薦一款遊戲';
    }
    const turn = !savedPreference && clarify(text, req.body.dialogue, previous);
    if (turn && turn.reply) return res.json({
      ...turn, mode: 'small-talk', grounded: false, sources: [], shoppingContext: previous,
    });
    const follow = parseFollowUp(message);
    const filters = (turn && turn.filters) || (previous && !wantsLibraryRecommendations(message) && refineShopping(message, previous));
    if (filters) {
      const { budget, preferences } = filters;
      const beginner = preferences.some(term => /新手|入門/.test(term));
      const profile = buildPersonalizationProfile(state, user?.id ?? null, clientProfile);
      const search = extractProductSearchIntent(preferences.join(' '));
      search.budgetMax = budget ?? null;
      const picks = state.games
        .filter(game => isCandidate(game, profile, budget) && matchesPreferences(game, preferences))
        .map(game => ({ game, score: scoreGameForSearch(game, search, profile) }))
        .sort((a, b) => b.score - a.score || getGameLowestPrice(a.game) - getGameLowestPrice(b.game))
        .slice(0, 2);
      const sources = picks.map(({ game }, i) => createCatalogSource(game, i));
      const conditions = [budget === undefined ? '不限預算' : money(budget) + ' 以內', ...preferences].join('、');
      const reply = sources.length ? [
        '依照你更新的條件（' + conditions + '），可以看看這幾款：',
        ...sources.map((source, i) => (i + 1) + '. ' + source.title + ' ' + source.price),
        ...(beginner ? picks.map(({ game }) => game.name + '：' + beginnerAdvice(game)) : []),
      ].filter(Boolean).join('\n') : '目前沒有符合「' + conditions + '」的遊戲。可以調整預算或換個類型。';
      return res.json({
        mode: 'product-search', grounded: sources.length > 0, sources, reply,
        shoppingContext: { ...filters, gameIds: picks.map(({game}) => game.id), prices: sources.map(s => s.price) },
      });
    }
    if (follow) {
      const clarify = (reply: string) => res.json({ reply, grounded: false, sources: [], mode: 'clarification' });
      if (!previous || follow.kind === 'clarify') {
        return clarify('你指的是哪款遊戲？請先告訴我想找的類型或預算，我再幫你挑選。');
      }
      const active = state.games.filter(game => game.isActive !== false);
      const { gameIds, focusedId, budget, preferences } = previous;
      if (!gameIds.length) return res.json({
        mode: 'clarification', grounded: false, sources: [], shoppingContext: previous,
        reply: '目前沒有候選商品，請先調整搜尋條件。',
      });
      if (follow.kind === 'compare') {
        if (gameIds.length < 2) return res.json({
          mode: 'clarification', grounded: false, sources: [], shoppingContext: previous,
          reply: '目前只有一款遊戲，請放寬條件或指定另一款一起比較。',
        });
        const pair = active.filter(game => gameIds.includes(game.id));
        if (pair.length !== 2 || pair.some(game => money(getGameLowestPrice(game)) !== previous.prices[gameIds.indexOf(game.id)])) {
          return clarify('先前的商品或價格有變動，請重新搜尋。');
        }
        const criteria = [...preferences, budget === undefined ? '' : '預算 ' + budget].join(' ');
        const result = buildProductComparison(state, criteria, user, clientProfile, pair);
        return res.json({
          mode: 'product-comparison', grounded: true, reply: result.reply, sources: result.sources,
          comparison: result.comparison,
          shoppingContext: { preferences, budget, gameIds: result.comparison.map(row => row.gameId),
            prices: result.comparison.map(row => row.price) },
        });
      }
      const selected = focusedId ?? (gameIds.length === 1 ? gameIds[0] : undefined);
      if (follow.kind === 'cheaper') {
        const anchors = (selected ? [selected] : gameIds).map(id => active.find(game => game.id === id));
        if (anchors.some(game => !game)) return clarify('先前的商品已下架，請重新搜尋。');
        const price = Math.max(...anchors.map(game => getGameLowestPrice(game!)));
        const profile = buildPersonalizationProfile(state, user?.id ?? null);
        const games = active.filter(game => {
          if (!isCandidate(game, profile, budget)) return false;
          const cost = getGameLowestPrice(game);
          return cost > 0 && cost < price && matchesPreferences(game, preferences);
        }).sort((a, b) => getGameLowestPrice(a) - getGameLowestPrice(b)).slice(0, 2);
        if (!games.length) return res.json({
          reply: '目前沒有符合原本條件又更便宜的遊戲。要換個類型看看嗎？',
          grounded: false, mode: 'product-search', sources: [], shoppingContext: previous,
        });
        const sources = games.map((game, i) => createCatalogSource(game, i, '符合原本條件，價格更低'));
        return res.json({
          mode: 'product-search', grounded: true, sources,
          reply: ['比 ' + money(price) + ' 便宜的選擇有', ...sources.map((s, i) => (i + 1) + '. ' + s.title + ' ' + s.price)].join('\n'),
          shoppingContext: { preferences, budget, gameIds: games.map(game => game.id), prices: sources.map(s => s.price) },
        });
      }
      const id = follow.index ? gameIds[follow.index - 1] : selected;
      if (!id) return res.json({
        reply: '請指定畫面上的商品，例如「第一款」或「第二款」。',
        grounded: false, mode: 'clarification', sources: [], shoppingContext: previous,
      });
      const game = active.find(item => item.id === id);
      if (!game) return clarify('這款遊戲已下架，請重新搜尋。');
      const sources = [createCatalogSource(game, 0)];
      const shoppingContext = { ...previous, focusedId: id };
      if (follow.kind === 'cart') {
        if (req.body.regenerate) return clarify('請重新確認要加入購物車的商品。');
        const variant = game.variants?.find(v => v.stock > 0 && toPrice(v.price) === getGameLowestPrice(game));
        if (!variant || previous.prices[gameIds.indexOf(id)] !== sources[0].price ||
            toPrice(variant.price) !== getGameLowestPrice(game) ||
            (budget !== undefined && toPrice(variant.price) > budget)) {
          return clarify('目前可購買的版本或價格有變動，請到商品頁確認後再加入購物車。');
        }
        const step = addRecommendedGameToCart(state, user, game);
        if (!(await saveActions([step]))) return;
        return res.json({
          mode: 'shopping-agent', reply: step.detail, grounded: true, sources, shoppingContext,
          agentPlan: { goal: message, summary: game.name, steps: [step], nextHref: step.href },
        });
      }
      const beginner = /新手|入門|上手/.test(message);
      return res.json({
        mode: 'product-detail', grounded: true, sources, shoppingContext,
        reply: game.name + ' 最低 ' + sources[0].price + '，目前庫存 ' + getAvailableStock(game) + ' 件。' +
          (beginner ? beginnerAdvice(game) : guideText(game) || '目前缺少這款遊戲的玩法資料。'),
      });
    }

    const contextFor = (sources: ChatSource[], criteria = message) => {
      const gameIds = sources.slice(0, 2).flatMap(source => source.gameId ?? []);
      const prices = sources.slice(0, 2).map(source => source.price);
      return gameIds.length ? { gameIds, prices, budget: extractBudget(criteria) ?? undefined, preferences: shoppingPreferences(criteria) } : undefined;
    };
    const mentioned = findMentionedGames(state.games, message);
    // A title such as "Checkout fixture" is not an instruction to buy.
    let intentText = message;
    for (const game of mentioned) {
      const start = intentText.toLowerCase().indexOf(game.name.toLowerCase());
      if (start >= 0) intentText = intentText.slice(0, start) + ' ' + intentText.slice(start + game.name.length);
    }
    const classified = classifyChatIntent(intentText, () => mentioned.length >= 2);
    const candidate = user && user.username !== 'demo_user' && !mentioned.length &&
      ['service', 'recommendation', 'search', 'decision'].includes(classified)
      ? detectMemory(message) : null;
    const original = candidate ? 'recommendation' : classified;
    const tool = await selectCatalogTool(original, message, mentioned.length, openaiClient, stream?.signal);
    if (res.destroyed) return;
    const toolInfo = tool ? { tool: tool.name, provider: tool.provider } : {};
    const intent = candidate ? 'recommendation' : tool?.name === 'compare_games' ? 'comparison'
      : tool?.name === 'search_games' ? 'search'
      : tool?.name === 'recommend_games' ? 'recommendation' : original;
    if (tool?.name === 'show_editions' ||
        (mentioned.length === 1 && ['service', 'search', 'recommendation'].includes(intent) &&
        /版本|價格|多少錢|庫存|現貨|有貨|售價|price|stock|edition/i.test(intentText) && !/訂單|退款|付款|配送/.test(intentText))) {
      const game = mentioned[0];
      const sources = [createCatalogSource(game, 0)];
      const available = getAvailableStock(game) > 0;
      if (!available) delete sources[0].price;
      return res.json({
        ...toolInfo,
        mode: 'product-detail', grounded: true, sources,
        reply: game.name + '：' + (available ? describeVariants(game) : '目前已售完。'),
        shoppingContext: available ? contextFor(sources) : undefined,
      });
    }
    if (intent === 'order-care') {
      if (!user) {
        return res.json({
          reply: '登入後我才能幫你查看自己的訂單售後狀態。你可以使用試用帳號快速登入，再到訂單中心建立或查看訂單。',
          grounded: false,
          mode: 'order-auth-required',
          sources: [],
          ...(debugEnabled ? { debug: buildRagDebug(message) } : {}),
        });
      }

      const care = buildOrderCare(state.orders[user.id] || []);
      if (!care) {
        return res.json({
          reply: '目前還沒有看到你的訂單。你可以先到商店選商品加入購物車，結帳後我就能幫你整理付款和退款下一步。',
          grounded: true,
          mode: 'order-care-empty',
          sources: [],
          ...(debugEnabled ? { debug: buildRagDebug(message) } : {}),
        });
      }

      return res.json({
        reply: care.reply,
        grounded: true,
        mode: 'order-care',
        sources: care.sources,
        orderCare: care.orderCare,
        ...(debugEnabled ? { debug: buildRagDebug(message) } : {}),
      });
    }

    if (intent === 'order-status') {
      if (!user) {
        return res.json({
          reply: '登入後我才能幫你查看自己的訂單狀態。你也可以先到訂單中心查看，或使用試用帳號快速登入體驗完整流程。',
          grounded: false,
          mode: 'order-auth-required',
          sources: [],
          ...(debugEnabled ? { debug: buildRagDebug(message) } : {}),
        });
      }

      const summary = buildOrderStatusReply(state.orders[user.id] || []);
      return res.json({
        reply: summary.reply,
        grounded: true,
        mode: 'order-status',
        sources: summary.sources,
        ...(debugEnabled ? { debug: buildRagDebug(message) } : {}),
      });
    }

    if (intent === 'cart-review') {
      if (!user) {
        return res.json({
          reply: '登入後我才能幫你查看自己的購物車。你可以使用試用帳號快速登入，再把商品加入購物車，我就能幫你做結帳前建議。',
          grounded: false,
          mode: 'cart-auth-required',
          sources: [],
          ...(debugEnabled ? { debug: buildRagDebug(message) } : {}),
        });
      }

      const review = buildCartReview(state.carts[user.id] || []);
      return res.json({
        reply: review.reply,
        grounded: review.grounded,
        mode: 'cart-review',
        sources: review.sources,
        cartReview: review.cartReview,
        ...(debugEnabled ? { debug: buildRagDebug(message) } : {}),
      });
    }

    if (intent === 'shopping-agent') {
      if (req.body.regenerate) return res.json({ mode: 'clarification', grounded: false, sources: [], reply: '請重新確認要進行的操作。' });
      const agent = buildShoppingAgentPlan(state, message, user, clientProfile);
      if (!(await saveActions(agent.agentPlan.steps))) return;
      const debugMatches = debugEnabled ? retrieveRagContext(state, message, 4) : [];
      return res.json({
        reply: agent.reply,
        grounded: agent.sources.length > 0,
        mode: user || hasClientSignals ? 'personalized-shopping-agent' : 'shopping-agent',
        sources: agent.sources,
        shoppingContext: contextFor(agent.sources),
        agentPlan: agent.agentPlan,
        ...(debugEnabled ? { debug: buildRagDebug(message, debugMatches) } : {}),
      });
    }

    if (intent === 'comparison') {
      const comparison = buildProductComparison(state, message, user, clientProfile);
      const debugMatches = debugEnabled ? retrieveRagContext(state, message, 4) : [];
      return res.json({
        ...toolInfo,
        reply: comparison.reply,
        grounded: comparison.sources.length > 0,
        mode: user || hasClientSignals ? 'personalized-product-comparison' : 'product-comparison',
        sources: comparison.sources,
        shoppingContext: contextFor(comparison.sources),
        comparison: comparison.comparison,
        ...(debugEnabled ? { debug: buildRagDebug(message, debugMatches) } : {}),
      });
    }

    const browser = browserScores(state.games, req.body?.browserVector);
    const route = browser || process.env.HYBRID_SEARCH === 'true'
      ? await routeCatalogIntent(intent, message, async () => browser ?? semanticScores(db, state.games, message), Boolean(browser))
      : { intent, scores: undefined, candidates: undefined };
    const { scores } = route;
    if (route.intent === 'search') {
      const search = buildProductSearch(state, message, user, clientProfile, scores, route.candidates);
      const polished = tool ? null : await polishRecommendationReply({ stream, openaiClient, message, recommendation: search });
      const debugMatches = debugEnabled ? retrieveRagContext(state, message, 4) : [];
      return res.json({
        reply: polished?.reply || search.reply,
        grounded: search.sources.length > 0,
        mode: user || hasClientSignals ? 'personalized-product-search' : 'product-search',
        provider: polished?.provider,
        ...toolInfo,
        sources: search.sources,
        shoppingContext: contextFor(search.sources),
        ...(debugEnabled ? { debug: buildRagDebug(message, debugMatches) } : {}),
      });
    }

    if (intent === 'decision') {
      const decision = buildProductDecision(state, message, user, clientProfile, scores);
      const polished = tool ? null : await polishRecommendationReply({ stream, openaiClient, message, recommendation: decision });
      const debugMatches = debugEnabled ? retrieveRagContext(state, message, 4) : [];
      return res.json({
        reply: polished?.reply || decision.reply,
        grounded: decision.sources.length > 0,
        mode: user || hasClientSignals ? 'personalized-product-decision' : 'product-decision',
        provider: polished?.provider,
        ...toolInfo,
        sources: decision.sources,
        shoppingContext: contextFor(decision.sources),
        ...(debugEnabled ? { debug: buildRagDebug(message, debugMatches) } : {}),
      });
    }

    if (intent === 'recommendation') {
      let remembered = '';
      let memorySuggestion: Memory | null = null;
      if (user && user.username !== 'demo_user') {
        try {
          const saved = savedPreference ?? (db
            ? await db.assistantMemory.findUnique({ where: { userId: user.id } })
            : readAssistantMemory(user.id));
          const memory = parseMemory(saved);
          remembered = rememberedCriteria(message, memory);
          if (candidate) memorySuggestion = proposeMemory(candidate, memory);
        } catch {
          console.warn('Assistant preferences unavailable');
        }
      }
      const criteria = remembered ? message + ' ' + remembered : message;
      const recommendation = buildRecommendation(state, criteria, user, clientProfile, scores);
      const polished = tool ? null : await polishRecommendationReply({ stream, openaiClient, message, recommendation });
      const library = wantsLibraryRecommendations(message);
      const prefix = (library ? describeLibrary(state, user) + '\n' : '') +
        (remembered ? '已套用你的偏好：' + remembered + '。\n' : '');
      const debugMatches = debugEnabled ? retrieveRagContext(state, message, 4) : [];
      return res.json({
        reply: prefix + (polished?.reply || recommendation.reply),
        ...(memorySuggestion ? { memorySuggestion } : {}),
        grounded: recommendation.sources.length > 0,
        mode: user || hasClientSignals ? 'personalized-recommendation' : 'product-recommendation',
        provider: polished?.provider,
        ...toolInfo,
        sources: recommendation.sources,
        shoppingContext: contextFor(recommendation.sources, criteria),
        ...(debugEnabled ? { debug: buildRagDebug(message, debugMatches) } : {}),
      });
    }

    const allowCatalog = mentioned.length > 0 || isCustomerServiceQuestion(message);
    const contexts = retrieveRagContext(state, message, 4)
      .filter(item => allowCatalog || item.doc.type !== 'catalog');
    const sourceItems: ChatSource[] = contexts.map((item) => ({
      id: item.doc.id,
      title: item.doc.title,
      type: item.doc.type,
      score: item.score,
    }));
    const grounded = contexts.length > 0;

    if (!grounded && !isCustomerServiceQuestion(message)) {
      return res.json({
        reply: buildCustomerServiceFallbackReply(message, false),
        grounded: false,
        mode: 'out-of-scope',
        sources: [],
        ...(debugEnabled ? { debug: buildRagDebug(message, contexts) } : {}),
      });
    }

    const contextText = contexts
      .map((item, index) => `[資料 ${index + 1}] ${item.doc.title}：${item.doc.content}`)
      .join('\n');

    const result = await queryAssistant({
      stream,
      openaiClient,
      temperature: grounded ? 0.2 : 0.35,
      messages: [
        { role: 'system', content: buildSystemPrompt(grounded) },
        {
          role: 'user',
          content: grounded
            ? `使用者問題：${message}\n\n商城資料：\n${contextText}`
            : `使用者問題：${message}`,
        },
      ],
    });

    return res.json({
      reply: result?.reply || buildCustomerServiceFallbackReply(message, grounded),
      grounded,
      mode: grounded ? (result ? 'service-rag' : 'service-rag-fallback') : result ? 'general-service' : 'service-fallback',
      provider: result?.provider,
      sources: sourceItems,
      ...(debugEnabled ? { debug: buildRagDebug(message, contexts) } : {}),
    });
  });
}

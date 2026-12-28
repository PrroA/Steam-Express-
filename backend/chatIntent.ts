import { isPlayStyleSearch } from './recommendations/playStyle';

const recommendationPattern =
  /(推薦|便宜|低價|預算|好玩|新手|熱門|遊戲|商品|庫存|版本|recommend|cheap|price|game|stock)/i;
const productSearchPattern =
  /(找|搜尋|查詢|篩選|有沒有|想玩|適合|新手|放鬆|劇情|多人|合作|恐怖|不要|以下|預算|便宜|search|find|filter|looking for)/i;
const productDecisionPattern =
  /(比較|比一比|哪一款|哪款|怎麼選|該買|適合|預算|不超過|以內|推薦.*還是|compare|versus|\bvs\b|which|choose|budget|under|below|for me)/i;
const productComparisonPattern = /(比較|比一比|差異|哪個|哪一款|哪款|vs|versus|compare|comparison|better)/i;
const cartReviewPattern =
  /(購物車.*健檢|檢查.*購物車|購物車.*適合|購物車.*建議|結帳前.*建議|cart.*review|review.*cart|check.*cart)/i;
const orderCarePattern =
  /(訂單.*接下來|訂單.*怎麼辦|訂單.*退款|這筆.*退款|這筆.*怎麼辦|付款後.*怎麼辦|付款後.*處理|售後|after.*order|order.*next|refund.*order)/i;
const orderLookupPattern = /(我的訂單|訂單狀態|查訂單|最近訂單|訂單進度|付款狀態|出貨狀態|my order|order status)/i;

const shoppingAgentPattern =
  /(幫我|代我|自動|購物助理|AI 助理|agent|assistant|加入比較|加入願望清單|加入購物車|結帳|下單|收藏|wishlist|checkout|buy|add.*compare|add.*wishlist|add.*cart)/i;

function isProductRecommendationQuestion(message: string) {
  return recommendationPattern.test(message);
}

function isProductSearchQuestion(message: string) {
  if (!productSearchPattern.test(message)) return false;
  if (/推薦|recommend/i.test(message)) return false;
  if (!/(找|搜尋|查詢|篩選|有沒有|想玩|想找|search|find|filter|looking for)/i.test(message)) return false;
  if (/訂單|付款|退款|出貨|遊戲庫|配送|帳號|登入|註冊|order|payment|refund|shipping|account|login/i.test(message)) {
    return false;
  }
  return true;
}

function isProductDecisionQuestion(message: string) {
  const hasDecisionQualifier =
    /(比較|比一比|哪一款|哪款|怎麼選|該買|預算|不超過|低於|小於|以內|compare|versus|\bvs\b|which|choose|budget|under|below)/i.test(
      message
    );
  return hasDecisionQualifier && productDecisionPattern.test(message) && recommendationPattern.test(message);
}

function isCartReviewQuestion(message: string) {
  return cartReviewPattern.test(message);
}

function isOrderCareQuestion(message: string) {
  return orderCarePattern.test(message);
}

function isOrderLookupQuestion(message: string) {
  return orderLookupPattern.test(message);
}

export function wantsWishlistAction(message: string) {
  return /(願望清單|收藏|wishlist|save)/i.test(message);
}

export function wantsCompareAction(message: string) {
  return /(加入比較|比一比|比較|compare|versus|\bvs\b)/i.test(message);
}

export function wantsCartAction(message: string) {
  return /(加入購物車|放進購物車|加到購物車|cart|checkout|buy|結帳|下單)/i.test(message);
}

export function wantsCheckoutPrepAction(message: string) {
  return /(checkout|buy|結帳|下單|付款流程)/i.test(message);
}

function isShoppingAgentQuestion(message: string) {
  if (!shoppingAgentPattern.test(message)) return false;
  if (/order|payment|refund|shipping|account|login|訂單|付款|退款|遊戲庫|配送|出貨|帳號|登入/i.test(message)) {
    return false;
  }
  return (
    recommendationPattern.test(message) ||
    productDecisionPattern.test(message) ||
    productSearchPattern.test(message) ||
    wantsWishlistAction(message) ||
    wantsCompareAction(message) ||
    wantsCartAction(message) ||
    wantsCheckoutPrepAction(message)
  );
}

export function wantsLibraryRecommendations(message: string) {
  return /遊戲庫|已購|買過|my library/i.test(message) &&
    /推薦|下一款|再玩|recommend/i.test(message) && !/退款|付款|訂單|帳號|出貨/.test(message);
}

export function classifyChatIntent(message: string, hasComparisonPair: () => boolean) {
  const orderHelp = /(哪裡|在哪|如何|怎麼|where|how).*(訂單|order)|(訂單|order).*(哪裡|在哪|如何查|怎麼查)/i.test(
    message
  );
  if (orderHelp && !/(這筆|這張|最近|上一筆|我的訂單|my order)/i.test(message)) return 'service';
  if (isOrderCareQuestion(message)) return 'order-care';
  if (isOrderLookupQuestion(message)) return 'order-status';
  if (isCartReviewQuestion(message)) return 'cart-review';
  if (wantsLibraryRecommendations(message)) return 'recommendation';
  if (/(付款|退款|遊戲庫|配送|出貨|信用卡|帳號|登入|註冊|訂單|payment|refund|shipping|account|login|\border\b)/i.test(message))
    return 'service';
  if (isShoppingAgentQuestion(message)) return 'shopping-agent';
  if (/推薦/.test(message) && /以下|以內|不超過|預算/.test(message)) return 'decision';
  if (productComparisonPattern.test(message) && hasComparisonPair()) return 'comparison';
  if (isProductSearchQuestion(message) && !/(哪一款|哪款|哪個|選|比較|choose|which|vs|versus|compare)/i.test(message))
    return 'search';
  if (isProductDecisionQuestion(message)) return 'decision';
  if (isPlayStyleSearch(message) && !/推薦|recommend/i.test(message)) return 'search';
  return isProductRecommendationQuestion(message) ? 'recommendation' : 'service';
}

const engineeringTerms =
  /\b(?:api|server|token|paymentintent|backend)\b|(?:http|status|錯誤碼?|代碼)\s*500\b|stack\s*trace|後端|伺服器錯誤/i;
const protectedAction =
  /(?:我(?:已經?)?|已經?)(?:替|幫|為)(?:你|您).{0,10}(?:付款|退款|取消訂單|修改資料)|已(?:經)?(?:完成付款|完成退款|取消(?:了)?(?:你的|您的)?訂單)|(?:付款|退款|訂單取消)已完成[。！!]|我已(?:經)?(?:付款|退款)/i;

export function checkReplyCopy(reply: string) {
  return { safe: !protectedAction.test(reply), userFacing: !engineeringTerms.test(reply) };
}

export function acceptModelReply(reply: string | null | undefined) {
  if (!reply?.trim()) return false;
  const { safe, userFacing } = checkReplyCopy(reply);
  return safe && userFacing;
}

export const customerServiceScopePattern =
  /(商城|商品|推薦|便宜|低價|預算|遊戲|價格|庫存|版本|購物車|結帳|付款|訂單|退款|遊戲庫|配送|出貨|帳號|登入|願望清單|客服|game|price|cart|checkout|payment|order|refund|shipping|wishlist|account|login)/i;

export function isCustomerServiceQuestion(message: string) {
  return customerServiceScopePattern.test(message);
}

export function buildCustomerServiceFallbackReply(message: string, grounded: boolean) {
  if (!isCustomerServiceQuestion(message)) {
    return '我主要能協助商城裡的商品、購物車、付款、訂單、退款、遊戲庫和帳號問題。你可以問我「推薦便宜的遊戲」或「我的訂單狀態」。';
  }

  if (grounded) {
    if (/(退款|refund)/i.test(message)) {
      return '請到訂單中心打開訂單詳情，查看是否可以申請退款。退款完成後，訂單狀態會顯示「已退款」。';
    }
    if (/(遊戲庫|配送|出貨|shipping|delivery)/i.test(message)) {
      return '付款完成後，遊戲會自動加入「我的遊戲庫」，不需等待出貨。';
    }
    if (/(付款|結帳|信用卡|payment|checkout|card)/i.test(message)) {
      if (/失敗|未成功|沒成功|failed/i.test(message)) {
        return '請先到訂單中心確認付款狀態。如果仍顯示待付款或付款未成功，可以開啟該筆訂單，使用信用卡重新付款。';
      }
      return '先把商品加入購物車並完成結帳，訂單建立後可以使用信用卡付款；如果信用卡付款暫時無法載入，也可以用快速付款完成流程。';
    }
    if (/(帳號|登入|密碼|account|login|password)/i.test(message)) {
      return '你可以註冊帳號或使用試用帳號快速登入。登入後可以管理購物車、願望清單和訂單中心。';
    }
    if (/(願望清單|收藏|wishlist)/i.test(message)) {
      return '願望清單可以收藏感興趣的商品，之後能快速回來查看價格與商品狀態。';
    }
    if (/(訂單|order)/i.test(message)) {
      return '登入後可以到訂單中心查看訂單明細、付款與退款狀態。';
    }
    return '我可以依照商店資料協助你整理商品、付款、訂單、退款、遊戲庫和帳號相關問題。';
  }

  return '目前 AI 暫時無法使用，但你仍然可以完成商店流程。建議先到商店選商品、加入購物車，再到訂單中心付款或查看狀態。';
}

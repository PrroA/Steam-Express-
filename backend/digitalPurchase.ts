import { normalizeOrderStatus } from './orderStatus';

export function purchaseConflict(
  orders: { status: string; items: { id: number }[] }[] = [],
  items: { id: number; quantity: number }[]
) {
  const ids = new Set(items.map(item => item.id));
  if (ids.size !== items.length || items.some(item => item.quantity !== 1)) {
    return '每款遊戲只能選一份，請移除重複商品後重新選擇。';
  }
  for (const order of orders) {
    const status = normalizeOrderStatus(order.status);
    if (status === 'cancelled' || status === 'refunded') continue;
    if (order.items.some(item => ids.has(item.id))) {
      return status === 'paid' ? '遊戲已在你的遊戲庫中。' : '已有這款遊戲的訂單，請到我的訂單查看。';
    }
  }
}

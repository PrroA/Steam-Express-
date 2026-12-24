import type { Order } from '../../types/domain';
import {
  FULFILLMENT_STATUS,
  getFulfillmentStatusLabel,
  getOrderStatusLabel,
  normalizeFulfillmentStatus,
} from '../../utils/orderStatus';
import { statusBadgeClass } from './statusStyles';

const fulfillmentClasses = {
  [FULFILLMENT_STATUS.PENDING_SHIPMENT]: 'bg-[#2f3b4a] text-zinc-400 border-[#9eb4c855]',
  [FULFILLMENT_STATUS.SHIPPED]: 'bg-[#1f3550] text-[#8fd1ff] border-[#8fd1ff55]',
  [FULFILLMENT_STATUS.DELIVERED]: 'bg-[#1f3b2a] text-yellow-300 border-[#8bc53f55]',
};

function fulfillmentBadgeClass(status?: Order['fulfillmentStatus']) {
  return fulfillmentClasses[normalizeFulfillmentStatus(status)];
}

interface OrderListProps {
  orders: Order[];
  selectedOrderId?: string;
  onSelectOrder: (order: Order) => void;
  onViewOrderDetail: (orderId: string) => void;
  onReorder: (orderId: string) => void;
  reorderingOrderId?: string | null;
  focusOrderId?: string | null;
}

export function OrderList({
  orders,
  selectedOrderId,
  onSelectOrder,
  onViewOrderDetail,
  onReorder,
  reorderingOrderId,
  focusOrderId,
}: OrderListProps) {
  if (orders.length === 0) return null;

  return (
    <div className="steam-panel mt-5 rounded-lg border border-zinc-700 p-5">
      <h2 className="text-xl font-black text-zinc-100">訂單列表</h2>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {orders.map((order) => {
          const latestStatus = order.statusHistory?.[order.statusHistory.length - 1];
          return (
            <article
              key={order.id}
              id={`order-card-${order.id}`}
              className={`rounded-lg border p-4 transition ${
                selectedOrderId === order.id ? 'border-yellow-300 bg-zinc-900' : 'border-zinc-700 bg-zinc-900'
              } ${focusOrderId === order.id ? 'animate-pulse ring-2 ring-[#66c0f477] ring-offset-0' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-zinc-100">訂單 {order.id.slice(0, 8)}...</p>
                  <p className="mt-1 text-xs text-zinc-400">{new Date(order.date).toLocaleString()}</p>
                </div>
                <span
                  className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusBadgeClass(
                    order.status
                  )}`}
                >
                  {getOrderStatusLabel(order.status)}
                </span>
              </div>

              <div className="mt-3 flex items-center justify-between text-sm">
                <span className="text-zinc-400">金額</span>
                <span className="font-black text-yellow-300">${order.total.toFixed(2)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-zinc-400">
                <span>商品</span>
                <span>{order.items.reduce((sum, item) => sum + (item.quantity || 0), 0)} 件</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-zinc-400">
                <span>出貨</span>
                <span
                  className={`inline-flex rounded-md border px-2 py-0.5 font-bold ${fulfillmentBadgeClass(
                    order.fulfillmentStatus
                  )}`}
                >
                  {getFulfillmentStatusLabel(order.fulfillmentStatus)}
                </span>
              </div>

              <div className="mt-3 rounded-md border border-zinc-700 bg-zinc-900 p-2 text-xs">
                <p className="text-zinc-400">最近更新</p>
                <p className="mt-1 text-zinc-100">{getOrderStatusLabel(latestStatus?.status)}</p>
                <p className="mt-0.5 text-zinc-400">
                  {latestStatus?.at ? new Date(latestStatus.at).toLocaleString() : '尚無更新時間'}
                </p>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  aria-pressed={selectedOrderId === order.id}
                  onClick={() => onSelectOrder(order)}
                  className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-800"
                >
                  選擇
                </button>
                <button
                  type="button"
                  onClick={() => onViewOrderDetail(order.id)}
                  className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-800"
                >
                  詳細
                </button>
                <button
                  type="button"
                  onClick={() => onReorder(order.id)}
                  disabled={Boolean(reorderingOrderId)}
                  className="rounded-md border border-[#8bc53f66] bg-[#233a2a] px-3 py-2 text-xs font-semibold text-[#d6ecb2] transition hover:bg-[#2d4a35] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {reorderingOrderId === order.id ? '加入中...' : '再次購買'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

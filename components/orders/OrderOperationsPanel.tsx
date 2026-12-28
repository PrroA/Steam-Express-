import Link from 'next/link';
import type { Order } from '../../types/domain';
import {
  ORDER_STATUS,
  getOrderStatusLabel,
} from '../../utils/orderStatus';
import { statusBadgeClass } from './statusStyles';


interface OrderOperationsPanelProps {
  orders: Order[];
  selectedOrder: Order | null;
  onSelectOrderById: (orderId: string) => void;
  onCancelOrder: () => void;
  onRefundOrder: () => void;
  onRetryOrder: () => void;
  isOperating: boolean;
  operatingType: 'cancel' | 'refund' | 'retry' | null;
}

export function OrderOperationsPanel({
  orders,
  selectedOrder,
  onSelectOrderById,
  onCancelOrder,
  onRefundOrder,
  onRetryOrder,
  isOperating,
  operatingType,
}: OrderOperationsPanelProps) {
  return (
    <div className="steam-panel rounded-lg border border-zinc-700 p-5">
      <h2 className="text-xl font-black text-zinc-100">訂單操作</h2>

      {orders.length === 0 ? (
        <div className="mt-4 rounded-lg border border-zinc-700 bg-zinc-900 p-4">
          <p className="text-base font-bold text-zinc-100">目前還沒有訂單</p>
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            先到商店挑一款遊戲加入購物車，完成結帳後就能在這裡付款與追蹤狀態。
          </p>
          <Link href="/" className="steam-btn mt-4 inline-flex rounded-md px-4 py-2 text-sm">
            回到商店
          </Link>
        </div>
      ) : (
        <>
          <label className="mt-4 block text-sm text-zinc-400">選擇訂單</label>
          <select
            value={selectedOrder?.id || ''}
            onChange={(event) => onSelectOrderById(event.target.value)}
            disabled={isOperating}
            className="mt-2 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-700 focus:outline-none"
          >
            {orders.map((order) => (
              <option key={order.id} value={order.id}>
                訂單 {order.id.slice(0, 8)}... | ${order.total.toFixed(2)} | {getOrderStatusLabel(order.status)}
              </option>
            ))}
          </select>

          <div className="mt-4 rounded-lg border border-zinc-700 bg-zinc-900 p-4">
            <p className="text-xs text-zinc-400">總金額</p>
            <p className="mt-1 text-3xl font-black text-yellow-300">
              ${selectedOrder?.total?.toFixed(2) || '0.00'}
            </p>
            <p className="mt-2 text-xs text-zinc-400">
              訂單狀態
              <span
                className={`ml-2 inline-flex rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusBadgeClass(
                  selectedOrder?.status
                )}`}
              >
                {getOrderStatusLabel(selectedOrder?.status)}
              </span>
            </p>
            <p className="mt-2 text-xs text-zinc-400">
              建立時間：{selectedOrder?.date ? new Date(selectedOrder.date).toLocaleString() : '時間不明'}
            </p>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={onCancelOrder}
              disabled={
                isOperating ||
                !selectedOrder ||
                !([ORDER_STATUS.PENDING, ORDER_STATUS.PAYMENT_FAILED] as Array<Order['status']>).includes(
                  selectedOrder.status
                )
              }
              className="rounded-md border border-[#ff9f9f55] bg-[#4a202a] px-3 py-2 text-sm font-semibold text-[#ffd6d6] transition hover:bg-[#66303c] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {operatingType === 'cancel' ? '取消中...' : '取消訂單'}
            </button>
            <button
              type="button"
              onClick={onRefundOrder}
              disabled={isOperating || !selectedOrder || selectedOrder.status !== ORDER_STATUS.PAID}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm font-semibold text-zinc-100 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {operatingType === 'refund' ? '退款中...' : '申請退款'}
            </button>
            <button
              type="button"
              onClick={onRetryOrder}
              disabled={isOperating || !selectedOrder || selectedOrder.status !== ORDER_STATUS.PAYMENT_FAILED}
              className="rounded-md border border-zinc-700 bg-[#193142] px-3 py-2 text-sm font-semibold text-zinc-100 transition hover:bg-[#24445a] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {operatingType === 'retry' ? '準備中...' : '重新付款'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

import type { AdminOrder } from '../../services/adminService';
import {
  ORDER_STATUS_OPTIONS,
  getOrderStatusLabel,
} from '../../utils/adminUtils';

export function OrderManagementPanel({
  orders,
  onUpdateStatus,
}: {
  orders: AdminOrder[];
  onUpdateStatus: (orderId: string, status: AdminOrder['status']) => void;
}) {
  return (
    <div className="steam-panel mt-5 rounded-2xl p-6">
      <div className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
        <h2 className="text-xl font-black text-[#d8e6f3]">訂單管理</h2>
        <p className="text-xs text-[#8faac0]">共 {orders.length} 筆訂單</p>
      </div>
      <div className="mt-4 space-y-3">
        {orders.length === 0 ? (
          <div className="rounded-lg border border-[#66c0f433] bg-[#132434] p-5 text-sm text-[#9eb4c8]">
            目前還沒有訂單。完成一次結帳後，這裡會顯示訂單資料。
          </div>
        ) : (
          orders.map((order) => (
            <OrderRow
              key={order.id}
              order={order}
              onUpdateStatus={onUpdateStatus}
            />
          ))
        )}
      </div>
    </div>
  );
}

function OrderRow({
  order,
  onUpdateStatus,
}: {
  order: AdminOrder;
  onUpdateStatus: (orderId: string, status: AdminOrder['status']) => void;
}) {

  return (
    <div className="rounded-lg border border-[#66c0f433] bg-[#132434] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-bold text-[#d8e6f3]">訂單 {order.id.slice(0, 8)}...</p>
          <p className="text-xs text-[#8fb8d5]">
            使用者 #{order.userId} · ${order.total.toFixed(2)} · {getOrderStatusLabel(order.status)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={order.status}
            onChange={(event) => onUpdateStatus(order.id, event.target.value as AdminOrder['status'])}
            className="rounded-md border border-[#66c0f444] bg-[#162737] px-3 py-2 text-xs text-[#d8e6f3] focus:border-[#66c0f4aa] focus:outline-none"
          >
            {ORDER_STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {getOrderStatusLabel(status)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

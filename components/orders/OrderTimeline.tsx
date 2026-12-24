import type { Order } from '../../types/domain';
import { getOrderStatusLabel } from '../../utils/orderStatus';
import { statusBadgeClass } from './statusStyles';

export function OrderTimeline({ selectedOrder }: { selectedOrder: Order | null }) {
  if (!selectedOrder?.statusHistory?.length) return null;

  return (
    <div className="steam-panel mt-5 rounded-lg border border-zinc-700 p-5">
      <h2 className="text-xl font-black text-zinc-100">訂單狀態紀錄</h2>
      <div className="mt-4 space-y-3">
        {selectedOrder.statusHistory.map((node, index) => (
          <div
            key={`${node.status}-${node.at}-${index}`}
            className="border-l border-zinc-700 pl-3"
          >
            <div className="flex items-center justify-between">
              <span
                className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusBadgeClass(
                  node.status
                )}`}
              >
                {getOrderStatusLabel(node.status)}
              </span>
              <span className="text-xs text-zinc-400">{new Date(node.at).toLocaleString()}</span>
            </div>
            {node.note && <p className="mt-1 text-xs text-zinc-400">{node.note}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

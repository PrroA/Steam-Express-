import type { Order } from '../../types/domain';
import { ORDER_STATUS, getOrderStatusLabel } from '../../utils/orderStatus';

interface OrderActionSummaryProps {
  orders: Order[];
}

export function OrderActionSummary({ orders }: OrderActionSummaryProps) {
  const unpaidCount = orders.filter((order) => order.status === ORDER_STATUS.PENDING).length;
  const failedCount = orders.filter((order) => order.status === ORDER_STATUS.PAYMENT_FAILED).length;
  const paidCount = orders.filter((order) => order.status === ORDER_STATUS.PAID).length;
  const latestOrder = [...orders].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];

  return (
    <section aria-label="訂單提醒">
      <div className="member-stats">
        <SummaryCard label="待付款" value={`${unpaidCount} 筆`} highlight={unpaidCount > 0} />
        <SummaryCard label="付款未成功" value={`${failedCount} 筆`} danger={failedCount > 0} />
        <SummaryCard label="付款完成" value={`${paidCount} 筆`} />
        <SummaryCard label="最近狀態" value={latestOrder ? getOrderStatusLabel(latestOrder.status) : '尚無訂單'} />
      </div>
    </section>
  );
}

function SummaryCard({
  label,
  value,
  highlight = false,
  danger = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  danger?: boolean;
}) {
  const textClass = danger ? 'text-[#ff9e9e]' : highlight ? 'text-[#ffcf5a]' : 'text-zinc-100';

  return (
    <div className="border-l border-zinc-700 pl-3">
      <p className="text-xs text-zinc-400">{label}</p>
      <p className={`mt-1 text-lg font-black ${textClass}`}>{value}</p>
    </div>
  );
}

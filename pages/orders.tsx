import { MemberNav } from '../components/MemberNav';
import { useEffect, useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { loadStripe } from '@stripe/stripe-js';
import {
  cancelOrder,
  refundOrder,
  retryOrderPayment,
} from '../services/orderService';
import { toast } from 'react-toastify';
import { useOrdersPage } from '../hooks/useOrdersPage';
import { OrderOperationsPanel } from '../components/orders/OrderOperationsPanel';
import { OrderPaymentPanel } from '../components/orders/OrderPaymentPanel';
import { OrderList } from '../components/orders/OrderList';
import { OrderTimeline } from '../components/orders/OrderTimeline';
import { PaymentSuccessBanner } from '../components/orders/PaymentSuccessBanner';
import { ErrorState } from '../components/ui/PageStates';
import { OrdersPageSkeleton } from '../components/ui/PageSkeletons';
import { OrderActionSummary } from '../components/orders/OrderActionSummary';
import type { Order } from '../types/domain';
import { trackJourneyEvent } from '../utils/journeyTracker';
import { ORDER_STATUS, getOrderStatusLabel } from '../utils/orderStatus';

type OrderStatusFilter = 'ALL' | Order['status'];

const statusFilters: Array<{ id: OrderStatusFilter; label: string }> = [
  { id: 'ALL', label: '全部' },
  { id: ORDER_STATUS.PENDING, label: getOrderStatusLabel(ORDER_STATUS.PENDING) },
  { id: ORDER_STATUS.PAYMENT_FAILED, label: getOrderStatusLabel(ORDER_STATUS.PAYMENT_FAILED) },
  { id: ORDER_STATUS.PAID, label: getOrderStatusLabel(ORDER_STATUS.PAID) },
];

const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || '';
const stripePromise = stripePublishableKey ? loadStripe(stripePublishableKey) : null;

export default function OrdersPage() {
  const router = useRouter();
  const isPaymentSuccess = router.query.payment === 'success';
  const successOrderId = typeof router.query.orderId === 'string' ? router.query.orderId : '';
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('ALL');
  const [orderKeyword, setOrderKeyword] = useState('');
  const [spotlightOrderId, setSpotlightOrderId] = useState<string | null>(null);

  const {
    orders,
    selectedOrder,
    clientSecret,
    paymentIntentError,
    loading,
    error,
    operationLoading,
    operationType,
    loadOrders,
    setSelectedOrder,
    setSelectedOrderById,
    mutateOrder,
    confirmPaidOrder,
  } = useOrdersPage();

  useEffect(() => {
    if (!router.isReady) return;
    const preferredOrderId = typeof router.query.orderId === 'string' ? router.query.orderId : undefined;
    loadOrders(preferredOrderId);
  }, [loadOrders, router.isReady, router.query.orderId]);

  const handlePaymentSuccess = useCallback(
    async (paidOrderId: string) => {
      if (!(await confirmPaidOrder(paidOrderId))) {
        await router.replace({ pathname: '/orders', query: { orderId: paidOrderId } });
        return;
      }
      trackJourneyEvent({
        type: 'payment_success',
        title: '付款完成',
        subtitle: `訂單 ${paidOrderId.slice(0, 8)}...`,
        orderId: paidOrderId,
      });
      toast.success('付款完成，訂單已更新');
      await router.replace({ pathname: '/orders', query: { payment: 'success', orderId: paidOrderId } });
    },
    [confirmPaidOrder, router]
  );

  const handleCancelOrder = useCallback(() => {
    if (selectedOrder?.id) setSpotlightOrderId(selectedOrder.id);
    return mutateOrder(cancelOrder, '訂單已取消', 'cancel');
  }, [mutateOrder, selectedOrder?.id]);

  const handleRefundOrder = useCallback(() => {
    if (selectedOrder?.id) setSpotlightOrderId(selectedOrder.id);
    return mutateOrder(refundOrder, '退款已送出', 'refund');
  }, [mutateOrder, selectedOrder?.id]);

  const handleRetryOrder = useCallback(() => {
    if (selectedOrder?.id) setSpotlightOrderId(selectedOrder.id);
    return mutateOrder(retryOrderPayment, '可以重新付款了', 'retry');
  }, [mutateOrder, selectedOrder?.id]);

  const handleViewOrderDetail = useCallback(
    (orderId: string) => {
      router.push(`/orders/${orderId}`);
    },
    [router]
  );

  const filteredOrders = useMemo(() => {
    const keyword = orderKeyword.trim().toLowerCase();
    return orders.filter((order) => {
      const statusMatched = statusFilter === 'ALL' ? true : order.status === statusFilter;
      const keywordMatched = keyword ? order.id.toLowerCase().includes(keyword) : true;
      return statusMatched && keywordMatched;
    });
  }, [orders, orderKeyword, statusFilter]);

  useEffect(() => {
    if (!spotlightOrderId || selectedOrder?.id !== spotlightOrderId) return;
    const scrollTimer = window.setTimeout(() => {
      const target = document.getElementById(`order-card-${spotlightOrderId}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    const clearTimer = window.setTimeout(() => {
      setSpotlightOrderId(null);
    }, 1800);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [spotlightOrderId, selectedOrder?.id]);

  if (loading && orders.length === 0) {
    return <OrdersPageSkeleton />;
  }

  if (error && orders.length === 0) {
    return <ErrorState title="訂單載入失敗" description="目前無法取得訂單，請稍後再試。" onAction={() => loadOrders()} />;
  }

  if (router.query.pay === '1' && selectedOrder?.id === successOrderId && selectedOrder.status === 'pending') {
    return (
      <main className="mx-auto max-w-xl space-y-5 px-5 py-10 text-white">
        <h1 className="text-2xl font-bold">完成付款</h1>
        {selectedOrder.items.map(item => <p key={item.id}>{item.name} · {item.variantName}</p>)}
        <p>應付金額 ${selectedOrder.total.toFixed(2)}</p>
          <OrderPaymentPanel
            selectedOrder={selectedOrder}
            clientSecret={clientSecret}
            paymentIntentError={paymentIntentError}
            stripePromise={stripePromise}
            onPaid={handlePaymentSuccess}
          />
        <button className="text-sky-300" onClick={() => router.replace('/orders')}>稍後付款，查看我的訂單</button>
      </main>
    );
  }

  return (
    <main className="member-page">
        <MemberNav />
      <section className="w-full">
        <h1 className="mt-2 text-3xl font-black text-zinc-100">我的訂單</h1>
        <p className="mt-1 text-sm text-zinc-400">
          查看訂單狀態與付款紀錄。
        </p>

        {isPaymentSuccess && orders.some(order => order.id === successOrderId && order.status === 'paid') && (
          <PaymentSuccessBanner successOrderId={successOrderId} />
        )}

        {loading && <p className="mt-3 text-sm text-zinc-400">正在更新訂單...</p>}
        {error && (
          <div className="mt-3 rounded-md border border-[#ff9e9e66] bg-[#4a202a] px-3 py-2 text-sm text-[#ffd6d6]">
            訂單暫時沒有更新成功，請稍後再試。
          </div>
        )}

        <OrderActionSummary orders={orders} />

        <div id="order-actions" className="order-actions">
          <OrderOperationsPanel
            orders={orders}
            selectedOrder={selectedOrder}
            onSelectOrderById={setSelectedOrderById}
            onCancelOrder={handleCancelOrder}
            onRefundOrder={handleRefundOrder}
            onRetryOrder={handleRetryOrder}
            isOperating={operationLoading}
            operatingType={operationType}
          />

          <OrderPaymentPanel
            selectedOrder={selectedOrder}
            clientSecret={clientSecret}
            paymentIntentError={paymentIntentError}
            stripePromise={stripePromise}
            onPaid={handlePaymentSuccess}
          />
        </div>

        <section className="order-filters" aria-label="篩選訂單">
          <div className="flex flex-wrap gap-2">
            {statusFilters.map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => setStatusFilter(filter.id)}
                aria-pressed={statusFilter === filter.id}
              >
                {filter.label}
              </button>
            ))}
          </div>
          <input type="search" aria-label="搜尋訂單編號"
            value={orderKeyword}
            onChange={(event) => setOrderKeyword(event.target.value)}
            placeholder="輸入訂單編號，例如 8a4f"
            className="mt-3 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-700 focus:outline-none"
          />
          <p className="mt-2 text-xs text-zinc-400">
            目前顯示 {filteredOrders.length} / {orders.length} 筆
          </p>
        </section>

        {filteredOrders.length > 0 ? (
          <OrderList
            orders={filteredOrders}
            selectedOrderId={selectedOrder?.id}
            onSelectOrder={(order) => {
              setSelectedOrder(order);
              document.getElementById('order-actions')?.scrollIntoView({ block: 'start' });
            }}
            onViewOrderDetail={handleViewOrderDetail}
            focusOrderId={spotlightOrderId}
          />
        ) : (
          <div className="steam-panel mt-5 rounded-lg border border-zinc-700 p-6 text-center">
            <p className="text-lg font-black text-zinc-100">沒有符合條件的訂單</p>
            <p className="mt-2 text-sm text-zinc-400">可以調整篩選條件，或回到商店建立新的訂單。</p>
          </div>
        )}

        <OrderTimeline selectedOrder={selectedOrder} />
      </section>
    </main>
  );
}

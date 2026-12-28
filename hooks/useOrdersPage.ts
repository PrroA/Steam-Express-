import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import {
  createPaymentIntent,
  fetchOrders as fetchOrdersApi,
} from '../services/orderService';
import type { Order } from '../types/domain';
import { ORDER_STATUS } from '../utils/orderStatus';

type OrderActionResult = { message: string; order: Order };
type OrderActionRunner = (
  orderId: string,
  token?: string | null
) => Promise<OrderActionResult>;
type OrderOperationType = 'cancel' | 'refund' | 'retry';

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function useOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [operationLoading, setOperationLoading] = useState(false);
  const [operationType, setOperationType] = useState<OrderOperationType | null>(null);
  const [paymentIntentError, setPaymentIntentError] = useState<string | null>(null);

  const loadOrders = useCallback(async (preferredOrderId?: string) => {
    setLoading(true);
    setError(null);

    try {
      const token = localStorage.getItem('token');
      const data = await fetchOrdersApi(token);
      setOrders(data);

      const preferredOrder =
        (preferredOrderId && data.find((order) => order.id === preferredOrderId)) || null;
      const unpaidOrder = data.find((order) => order.status === ORDER_STATUS.PENDING);
      setSelectedOrder(preferredOrder || unpaidOrder || data[0] || null);

      return data;
    } catch (fetchError) {
      setError(getErrorMessage(fetchError, '載入訂單失敗'));
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const fetchClientSecret = async () => {
      if (!selectedOrder || selectedOrder.status !== ORDER_STATUS.PENDING) {
        setClientSecret(null);
        setPaymentIntentError(null);
        return;
      }

      setLoading(true);
      setPaymentIntentError(null);
      try {
        const token = localStorage.getItem('token');
        const data = await createPaymentIntent(selectedOrder.id, token);
        setClientSecret(data.clientSecret || null);
      } catch (fetchError) {
        setPaymentIntentError(
          getErrorMessage(fetchError, '信用卡付款暫時無法使用，你可以先用快速付款完成這筆訂單。')
        );
        setClientSecret(null);
      } finally {
        setLoading(false);
      }
    };

    fetchClientSecret();
  }, [selectedOrder]);

  const setSelectedOrderById = useCallback(
    (orderId: string) => {
      const nextOrder = orders.find((order) => order.id === orderId) || null;
      setSelectedOrder(nextOrder);
    },
    [orders]
  );

  const mutateOrder = useCallback(
    async (
      runner: OrderActionRunner,
      successText: string,
      nextOperationType: OrderOperationType
    ) => {
      if (!selectedOrder?.id) return;
      setOperationLoading(true);
      setOperationType(nextOperationType);
      try {
        const token = localStorage.getItem('token');
        await runner(selectedOrder.id, token);
        toast.success(successText);
        await loadOrders(selectedOrder.id);
      } catch (error) {
        const message = error instanceof Error ? error.message : '操作失敗';
        toast.error(message);
      } finally {
        setOperationLoading(false);
        setOperationType(null);
      }
    },
    [loadOrders, selectedOrder?.id]
  );

  const confirmPaidOrder = useCallback(
    async (orderId: string) => {
      let confirmed = false;
      for (let i = 0; i < 6; i += 1) {
        const latestOrders = await loadOrders(orderId);
        const target = latestOrders.find((order) => order.id === orderId);
        if (target?.status === ORDER_STATUS.PAID) {
          confirmed = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }

      if (!confirmed) {
        toast.info('付款已送出，訂單狀態同步中，請稍後重新整理確認。');
      }
      return confirmed;
    },
    [loadOrders]
  );

  return {
    orders,
    selectedOrder,
    clientSecret,
    loading,
    error,
    operationLoading,
    operationType,
    paymentIntentError,
    loadOrders,
    setSelectedOrder,
    setSelectedOrderById,
    mutateOrder,
    confirmPaidOrder,
  };
}

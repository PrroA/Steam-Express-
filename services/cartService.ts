import { isAxiosError } from 'axios';
import { apiClient, authHeader } from './apiClient';
import type { CartItem, Order } from '../types/domain';

export async function fetchCart(token?: string | null): Promise<CartItem[]> {
  const response = await apiClient.get('/cart', {
    headers: authHeader(token),
  });
  return response.data;
}

export function cartErrorMessage(error: unknown) {
  if (isAxiosError(error) && error.response?.status === 409) {
    const message = error.response.data?.message;
    if (message === '遊戲已在你的遊戲庫中。' || message === '已有這款遊戲的訂單，請到我的訂單查看。') return message;
    if (message === '購物車已有這款遊戲。' || message === '每款遊戲只能選一份，請移除重複商品後重新選擇。') {
      return '購物車已有這款遊戲。想換版本，請先移除原本的版本。';
    }
  }
  return '暫時無法加入購物車，請稍後再試。';
}

export async function addToCart(
  gameId: number,
  token?: string | null,
  variantId?: string
): Promise<{ message: string; cart: CartItem[] }> {
  const response = await apiClient.post(
    '/cart',
    { id: gameId, variantId },
    {
      headers: authHeader(token),
    }
  );
  return response.data;
}

export async function updateCartQuantity(
  id: number,
  quantity: number,
  token?: string | null,
  variantId?: string
): Promise<{ message: string; cart: CartItem[] }> {
  const response = await apiClient.patch(
    `/cart/${id}`,
    { quantity, variantId },
    {
      headers: authHeader(token),
    }
  );
  return response.data;
}

export async function removeFromCart(
  id: number,
  token?: string | null,
  variantId?: string
): Promise<{ message: string; cart: CartItem[] }> {
  const suffix = variantId ? `?variantId=${encodeURIComponent(variantId)}` : '';
  const response = await apiClient.delete(`/cart/${id}${suffix}`, {
    headers: authHeader(token),
  });
  return response.data;
}

export async function checkout(
  payload?: {
    checkoutKey?: string;
    contactEmail?: string;
    orderNote?: string;
    paymentMethod?: 'credit-card' | 'line-pay' | 'wallet';
  },
  token?: string | null
): Promise<{ message: string; order: Order }> {
  const response = await apiClient.post(
    '/checkout',
    payload || {},
    {
      headers: authHeader(token),
    }
  );
  return response.data;
}

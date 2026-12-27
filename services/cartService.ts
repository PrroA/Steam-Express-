import { apiClient, authHeader } from './apiClient';
import type { CartItem, Order } from '../types/domain';

export async function fetchCart(token?: string | null): Promise<CartItem[]> {
  const response = await apiClient.get('/cart', {
    headers: authHeader(token),
  });
  return response.data;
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
    fullName?: string;
    phone?: string;
    contactEmail?: string;
    shippingAddress?: string;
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

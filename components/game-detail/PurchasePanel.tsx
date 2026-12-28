import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fetchOrders } from '../../services/orderService';
import { FiShoppingCart, FiHeart, FiArrowRight } from 'react-icons/fi';
import type { GameVariant } from '../../types/domain';

export interface PriceInfo {
  currentText: string;
}

interface PurchasePanelProps {
  gameId: number;
  priceInfo: PriceInfo;
  variants?: GameVariant[];
  selectedVariantId?: string;
  onSelectVariant?: (variantId: string) => void;
  onAddToCart: () => void;
  onAddToWishlist: () => void;
  onGoToCart: () => void;
}

export function PurchasePanel({
  gameId,
  priceInfo,
  variants = [],
  selectedVariantId = '',
  onSelectVariant,
  onAddToCart,
  onAddToWishlist,
  onGoToCart,
}: PurchasePanelProps) {
  const [ownedId, setOwnedId] = useState<number>();
  useEffect(() => {
    let revision = 0;
    function refresh() {
      const current = ++revision;
      const token = localStorage.getItem('token');
      setOwnedId(undefined);
      if (!token) return;
      fetchOrders(token).then(orders => {
        if (revision !== current) return;
        if (orders.some(order => order.status === 'paid' && order.items.some(item => item.id === gameId))) {
          setOwnedId(gameId);
        }
      }).catch(() => {
        // Cart and checkout still enforce ownership when order history is unavailable.
      });
    }
    refresh();
    window.addEventListener('auth-user-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      revision++;
      window.removeEventListener('auth-user-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [gameId]);

  if (ownedId === gameId) {
    return (
      <aside className="buy-box">
        <h2>已在遊戲庫</h2>
        <Link className="primary-buy" href="/library">查看我的遊戲庫 <FiArrowRight /></Link>
      </aside>
    );
  }

  const selectedVariant =
    variants.find((variant) => variant.id === selectedVariantId) || variants[0] || null;
  const hasVariantStock = selectedVariant ? selectedVariant.stock > 0 : true;

  return (
    <aside className="buy-box">
      <h2>購買選項</h2>
      {variants.length > 0 && (
        <fieldset className="mt-5 grid gap-2">
          <legend className="mb-2 text-sm text-zinc-300">版本選擇</legend>
          {variants.map(variant => (
            <label key={variant.id} className="edition">
              <input type="radio" name="edition" checked={variant.id === selectedVariant?.id}
                onChange={() => onSelectVariant?.(variant.id)} />
              <span>{variant.name}<small>{variant.stock > 0 ? `剩餘 ${variant.stock} 份` : '目前無庫存'}</small></span>
              <b>{variant.price}</b>
            </label>
          ))}
        </fieldset>
      )}
      <div className="order-total" aria-live="polite">售價 <strong>{priceInfo.currentText}</strong></div>
      <button className="primary-buy" onClick={onAddToCart} disabled={!hasVariantStock}>
        <FiShoppingCart />{hasVariantStock ? '加入購物車' : '目前無庫存'}
      </button>
      <div className="buy-links">
        <button onClick={onAddToWishlist}><FiHeart />加入願望清單</button>
        <button onClick={onGoToCart}>查看購物車<FiArrowRight /></button>
      </div>
    </aside>
  );
}

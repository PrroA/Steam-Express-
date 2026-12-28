import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiCheck, FiTrash2 } from 'react-icons/fi';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { toast } from 'react-toastify';
import { FaShoppingCart } from 'react-icons/fa';
import { checkout, fetchCart, removeFromCart } from '../services/cartService';
import { ErrorState } from '../components/ui/PageStates';
import { CartPageSkeleton } from '../components/ui/PageSkeletons';
import { AiSourceBadge } from '../components/ui/AiSourceBadge';
import { trackJourneyEvent } from '../utils/journeyTracker';
import { buildClientPreferenceProfile } from '../utils/aiPreferenceProfile';
import {
  generateBrowserCartReviewAdvice,
  type CartReviewAdvice,
} from '../utils/browserBuyingAdvice';
import type { CartItem } from '../types/domain';

type CheckoutStep = 1 | 2;

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function parsePrice(price: string) {
  return parseFloat((price || '$0').replace('$', '')) || 0;
}

export default function CartPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartLoading, setCartLoading] = useState(true);
  const [cartLoadError, setCartLoadError] = useState('');
  const [activeStep, setActiveStep] = useState<CheckoutStep>(1);
  const [contactEmail, setContactEmail] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationTriggered, setValidationTriggered] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeStep]);

  const loadCart = useCallback(async () => {
    const token = localStorage.getItem('token');
    setCartLoading(true);
    setCartLoadError('');
    try {
      const data = await fetchCart(token);
      const nextCart = Array.isArray(data) ? data : [];
      setCart(nextCart);
      if (nextCart.length === 0) setActiveStep(1);
    } catch {
      setCart([]);
      setCartLoadError('購物車暫時無法載入，請稍後再試。');
    } finally {
      setCartLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCart();
  }, [loadCart]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + parsePrice(item.price) * item.quantity, 0),
    [cart]
  );
  const itemCount = useMemo(() => cart.reduce((sum, item) => sum + (item.quantity || 0), 0), [cart]);
  const payableTotal = subtotal;

  const formErrors = useMemo(
    () => ({
      contactEmail: isValidEmail(contactEmail) ? '' : '請輸入有效的 Email。',
      agreed: agreed ? '' : '請確認訂單資料正確。',
    }),
    [agreed, contactEmail]
  );
  const hasFormErrors = Object.values(formErrors).some(Boolean);

  const handleRemove = async (itemToRemove: CartItem) => {
    const token = localStorage.getItem('token');
    const previousCart = cart;
    setCart((current) =>
      current.filter((item) => !(item.id === itemToRemove.id && item.variantId === itemToRemove.variantId))
    );
    try {
      const result = await removeFromCart(Number(itemToRemove.id), token, itemToRemove.variantId);
      if (result?.cart) setCart(result.cart);
      toast.success('已從購物車移除。');
    } catch {
      setCart(previousCart);
      toast.error('暫時無法移除商品，請再試一次。');
    }
  };

  const handleNextFromItems = () => {
    if (cart.length === 0) {
      toast.error('購物車是空的，請先加入商品。');
      return;
    }
    if (cart.some(item => item.quantity !== 1) || new Set(cart.map(item => item.id)).size !== cart.length) {
      toast.error('每款遊戲只能選一份，請移除重複商品後重新選擇。');
      return;
    }
    setActiveStep(2);
  };

  const handleSubmitOrder = async () => {
    if (isSubmitting) return;
    setValidationTriggered(true);
    if (hasFormErrors) {
      toast.error(Object.values(formErrors).find(Boolean) || '請確認資料是否完整。');
      setActiveStep(2);
      return;
    }

    const token = localStorage.getItem('token');
    try {
      setIsSubmitting(true);
      const result = await checkout(
        {
          checkoutKey: cart[0]?.checkoutKey,
          contactEmail: contactEmail.trim(),
          orderNote: orderNote.trim(),
          paymentMethod: 'credit-card',
        },
        token
      );
      const orderId = result.order.id;
      trackJourneyEvent({
        type: 'checkout_created',
        title: '建立訂單',
        subtitle: orderId ? `訂單 ${orderId.slice(0, 8)}...` : '等待付款',
        orderId,
        total: payableTotal,
      });
      await router.replace({ pathname: '/orders', query: { orderId, pay: '1' } });
    } catch {
      toast.error('訂單暫時無法建立，請再試一次。');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (cartLoading) return <CartPageSkeleton />;
  if (cartLoadError) return <ErrorState title="購物車暫時無法使用" description={cartLoadError} onAction={loadCart} />;

  if (cart.length === 0) {
    return (
      <main className="steam-shell purchase-flow flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-xl rounded-2xl p-10 text-center">
          <FaShoppingCart size={68} className="mx-auto text-[#58738a]" />
          <h1 className="mt-4 text-3xl font-black text-[#d8e6f3]">購物車是空的</h1>
          <p className="mt-2 text-[#9eb4c8]">先挑一款想玩的遊戲，加入購物車後就能建立訂單。</p>
          <Link href="/" className="steam-btn mt-5 inline-flex rounded-md px-5 py-2 text-sm">
            回到商店
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="steam-shell purchase-flow checkout">
      <section className="shop-width">
        <Link href="/#games" className="text-sm text-zinc-400 hover:text-white">← 返回商店</Link>
        <h1 className="my-5 text-3xl font-black md:text-4xl">購物車</h1>
        <div data-testid="checkout-stepper" className="checkout-steps">
          {[
            { id: 1, label: '確認商品' },
            { id: 2, label: '確認訂單' },
          ].map((step) => (
            <button
              key={step.id}
              type="button"
              onClick={() => step.id <= activeStep && setActiveStep(step.id as CheckoutStep)}
              aria-current={step.id === activeStep ? 'step' : undefined}
              disabled={step.id > activeStep || isSubmitting}
            >
              <span>{step.id < activeStep ? <FiCheck /> : step.id}</span>
              {step.label}
            </button>
          ))}
        </div>

        <div className="checkout-layout">
          <div className="min-w-0">
            {activeStep === 1 && (
              <>
                <h2 className="text-xl font-black text-[#d8e6f3]">商品明細</h2>
                <ul className="cart-lines">
                  {cart.map((item) => {
                    const unitPrice = parsePrice(item.price);
                    return (
                      <li key={`${item.id}-${item.variantId || 'default'}`} className="py-5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex items-center gap-3">
                            <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-md sm:h-20 sm:w-32">
                              <Image src={item.image || '/vercel.svg'} alt="" sizes="128px" fill style={{ objectFit: 'cover' }} />
                            </div>
                            <div>
                              <h3 className="text-base font-bold text-[#d8e6f3]"><Link href={`/game/${item.id}`}>{item.name}</Link></h3>
                              {item.variantName && <p className="text-xs text-[#8fb8d5]">{item.variantName}</p>}
                              <p className="text-xs text-[#9eb4c8]">單價 ${unitPrice.toFixed(2)}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                      {item.quantity !== 1 && <span>共 {item.quantity} 份，請移除後重選</span>}
                            <p className="ml-auto text-right font-bold tabular-nums sm:min-w-20">
                              ${(unitPrice * item.quantity).toFixed(2)}
                            </p>
                            <button type="button" onClick={() => handleRemove(item)} className="p-3 text-zinc-400 hover:text-red-400" aria-label={`移除 ${item.name}`} title="移除">
                              <FiTrash2 />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            {activeStep === 2 && (
              <>
                <h2 className="text-xl font-black text-[#d8e6f3]">確認訂單</h2>
                <p className="mt-1 text-sm text-[#9eb4c8]">付款完成後，遊戲會自動加入「我的遊戲庫」。</p>
                {cart.map(item => <p key={item.id}>{item.name} · {item.variantName} {item.price}</p>)}
                <div className="contact-fields">
                  <Field label="Email" error={validationTriggered ? formErrors.contactEmail : ''}>
                    <input type="email" autoComplete="email" data-testid="checkout-email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} placeholder="you@example.com" className="w-full rounded-md border border-[#66c0f444] bg-[#162737] px-3 py-2 text-sm text-[#d8e6f3] placeholder:text-[#89a8bf] focus:border-[#66c0f4aa] focus:outline-none" />
                  </Field>
                  <Field label="訂單備註">
                    <textarea value={orderNote} onChange={(event) => setOrderNote(event.target.value)} rows={3} placeholder="可以填寫希望我們注意的事項" className="w-full resize-none rounded-md border border-[#66c0f444] bg-[#162737] px-3 py-2 text-sm text-[#d8e6f3] placeholder:text-[#89a8bf] focus:border-[#66c0f4aa] focus:outline-none" />
                  </Field>
                  <label className="flex items-start gap-2 text-sm text-[#9eb4c8]">
                    <input data-testid="checkout-agree" type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-1" />
                    <span>我已確認遊戲版本與金額。</span>
                  </label>
                  {validationTriggered && formErrors.agreed && <p className="text-xs text-[#ff9e9e]">{formErrors.agreed}</p>}
                </div>
              </>
            )}


            <div data-testid="checkout-mobile-actions" className="mobile-pay lg:hidden">
              <strong>${payableTotal.toFixed(2)}</strong>
              {activeStep === 1 && (
                <button data-testid="checkout-next-payment-mobile" type="button" onClick={handleNextFromItems} className="steam-btn w-full rounded-md py-2.5 text-sm">
                  確認訂單
                </button>
              )}
              {activeStep === 2 && (
                <>
                  <button data-testid="checkout-submit-mobile" type="button" onClick={handleSubmitOrder} disabled={isSubmitting} className="steam-btn w-full rounded-md py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-60">
                    {isSubmitting ? '建立訂單中...' : '建立訂單並前往付款'}
                  </button>
                  <button type="button" onClick={() => setActiveStep(1)} className="w-full rounded-md border border-zinc-700 py-2.5 text-sm font-semibold text-[#d8e6f3] hover:bg-zinc-700">
                    回到購物車
                  </button>
                </>
              )}
            </div>
          </div>

          <aside data-testid="checkout-summary" className="buy-box checkout-summary">
            <h2>結帳摘要 <small>共 {itemCount} 件商品</small></h2>
            {cart.map(item => (
              <SummaryRow key={`${item.id}-${item.variantId}`}
                label={`${item.name} ${item.variantName || ''} × ${item.quantity}`}
                value={`${(parsePrice(item.price) * item.quantity).toFixed(2)}`} />
            ))}
            <div className="order-total" aria-live="polite">總金額 <strong>${payableTotal.toFixed(2)}</strong></div>

            {activeStep === 1 && (
              <button data-testid="checkout-next-payment" type="button" onClick={handleNextFromItems} className="steam-btn mt-4 hidden w-full rounded-md py-2.5 text-sm lg:block">
                確認訂單
              </button>
            )}
            {activeStep === 2 && (
              <div className="mt-4 hidden gap-2 lg:grid">
                <button data-testid="checkout-submit" type="button" onClick={handleSubmitOrder} disabled={isSubmitting} className="steam-btn w-full rounded-md py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-60">
                  {isSubmitting ? '建立訂單中...' : '建立訂單並前往付款'}
                </button>
                <button type="button" onClick={() => setActiveStep(1)} className="w-full rounded-md border border-zinc-700 py-2.5 text-sm font-semibold text-[#d8e6f3] hover:bg-zinc-700">
                  回到購物車
                </button>
              </div>
            )}
            <Link href="/" className="mt-2 block w-full rounded-md border border-zinc-700 py-2.5 text-center text-sm text-[#a9c1d5] hover:bg-zinc-700">
              繼續逛商店
            </Link>
          </aside>
          {activeStep === 1 && (
            <CartReviewPanel key={JSON.stringify(cart)} cart={cart} subtotal={subtotal} />
          )}
        </div>
      </section>
    </main>
  );
}

function Field({ label, error = '', children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm text-[#9eb4c8]">
      {label}
      <div className="mt-2">{children}</div>
      {error && <p className="mt-1 text-xs text-[#ff9e9e]">{error}</p>}
    </label>
  );
}

function CartReviewPanel({ cart, subtotal }: { cart: CartItem[]; subtotal: number }) {
  const [advice, setAdvice] = useState<CartReviewAdvice | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  async function toggle() {
    setOpen(!open);
    if (open || advice || loading) return;
    setLoading(true);
    try {
      setAdvice(await generateBrowserCartReviewAdvice(cart, {
        ...buildClientPreferenceProfile(cart[0]),
        averagePrice: subtotal / cart.length,
      }));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="text-sm">
      <button type="button" data-testid="cart-ai-review" aria-expanded={open}
        className="text-sky-300 hover:underline" onClick={toggle}>
        {open ? '收起建議' : '幫我檢查購物車'}
      </button>
      {open && loading && <p role="status">正在確認版本與數量…</p>}
      {open && advice && (
        <div data-testid="cart-ai-review-result" className="mt-2 space-y-2 leading-6">
          <p>{advice.summary}</p>
          {advice.concerns.slice(0, 2).map(item => <p key={item}>{item}</p>)}
          <AiSourceBadge source={advice.source} />
        </div>
      )}
    </div>
  );
}

function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between ${strong ? 'border-t border-[#66c0f433] pt-2 text-base font-black text-[#d8e6f3]' : 'text-[#9eb4c8]'}`}>
      <span>{label}</span>
      <span className={strong ? 'text-[#8bc53f]' : ''}>{value}</span>
    </div>
  );
}

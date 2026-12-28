import { MemberNav } from '../components/MemberNav';
import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import Image from 'next/image';
import Link from 'next/link';
import { toast } from 'react-toastify';
import { FaHeartBroken } from 'react-icons/fa';
import { addToCart, cartErrorMessage } from '../services/cartService';
import { ErrorState } from '../components/ui/PageStates';
import { WishlistPageSkeleton } from '../components/ui/PageSkeletons';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  (process.env.NODE_ENV === 'production' ? 'https://steam-express.onrender.com' : 'http://localhost:4000');

function parsePrice(priceText) {
  return parseFloat((priceText || '$0').replace('$', '')) || 0;
}

export default function WishlistPage() {
  const [wishlist, setWishlist] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState('default');

  const loadWishlist = useCallback(async () => {
    const token = localStorage.getItem('token');
    setLoading(true);
    setLoadError('');
    try {
      const response = await axios.get(`${API_BASE_URL}/wishlist`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setWishlist(Array.isArray(response.data) ? response.data : []);
    } catch {
      setLoadError('願望清單暫時無法載入，請稍後再試。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  const stats = useMemo(() => {
    const itemCount = wishlist.length;
    const totalPrice = wishlist.reduce((sum, game) => sum + parsePrice(game.price), 0);
    return { itemCount, totalPrice };
  }, [wishlist]);

  const filteredWishlist = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    const matched = wishlist.filter((game) => {
      if (!keyword) return true;
      return `${game.name || ''} ${game.description || ''}`.toLowerCase().includes(keyword);
    });

    if (sortOrder === 'default') return matched;
    const next = [...matched];
    if (sortOrder === 'price-low') next.sort((a, b) => parsePrice(a.price) - parsePrice(b.price));
    if (sortOrder === 'price-high') next.sort((a, b) => parsePrice(b.price) - parsePrice(a.price));
    if (sortOrder === 'name') next.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-Hant'));
    return next;
  }, [searchQuery, sortOrder, wishlist]);

  const handleRemoveFromWishlist = async (gameId) => {
    const token = localStorage.getItem('token');
    try {
      await axios.delete(`${API_BASE_URL}/wishlist/${gameId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setWishlist((prev) => prev.filter((game) => game.id !== gameId));
      toast.success('已從願望清單移除。');
    } catch {
      toast.error('暫時無法移除，請再試一次。');
    }
  };

  const handleAddToCart = async (gameId) => {
    const token = localStorage.getItem('token');
    try {
      await addToCart(gameId, token);
      setWishlist((prev) => prev.filter((game) => game.id !== gameId));
      toast.success('已加入購物車。');
    } catch (error) {
      toast.error(cartErrorMessage(error));
    }
  };

  if (loading) return <WishlistPageSkeleton />;
  if (loadError) return <ErrorState title="願望清單暫時無法使用" description={loadError} onAction={loadWishlist} />;

  if (wishlist.length === 0) {
    return (
      <main className="member-page">
        <MemberNav />
        <div className="mx-auto w-full max-w-xl rounded-lg p-10 text-center">
          <FaHeartBroken size={72} className="mx-auto text-[#58738a]" />
          <h1 className="mt-4 text-3xl font-black text-zinc-100">願望清單是空的</h1>
          <p className="mt-2 text-zinc-400">把感興趣的遊戲先收藏起來，之後可以快速加入購物車。</p>
          <Link href="/" className="steam-btn mt-5 inline-flex rounded-md px-5 py-2 text-sm">
            回到商店
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="member-page">
        <MemberNav />
      <section className="w-full">
        <div className="wish-heading">
          <h1>願望清單</h1>
          <p>{stats.itemCount} 款遊戲 · 總價 ${stats.totalPrice.toFixed(2)}</p>
          <div className="wish-tools">
            <input type="search" aria-label="搜尋願望清單"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜尋願望清單..."
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-700 focus:outline-none"
            />
            <select aria-label="願望清單排序"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-700 focus:outline-none"
            >
              <option value="default">預設排序</option>
              <option value="price-low">價格低到高</option>
              <option value="price-high">價格高到低</option>
              <option value="name">名稱 A-Z</option>
            </select>
          </div>
        </div>

        {filteredWishlist.length === 0 ? (
          <div className="steam-panel mt-5 rounded-lg border border-zinc-700 p-8 text-center">
            <p className="text-lg font-black text-zinc-100">沒有符合條件的商品</p>
            <p className="mt-2 text-sm text-zinc-400">可以換個關鍵字再搜尋一次。</p>
          </div>
        ) : (
          <div className="wish-grid">
            {filteredWishlist.map((game) => {
              const price = parsePrice(game.price);
              return (
                <article
                  key={game.id}
                  className="wish-item"
                >
                  <Link
                    href={`/game/${game.id}`}
                    className="shop-cover block"
                  >
                    <Image src={game.image || '/vercel.svg'} alt={game.name} fill sizes="(max-width: 640px) 100vw, 400px" style={{ objectFit: 'cover' }} />
                  </Link>
                  <div className="flex flex-1 flex-col justify-between gap-3">
                    <div>
                      <Link href={`/game/${game.id}`}>
                        <h2 className="text-xl font-black text-zinc-100 transition hover:text-yellow-300">{game.name}</h2>
                      </Link>
                      <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{game.description || '暫無描述'}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xl font-black text-yellow-300">${price.toFixed(2)}</p>
                      <div className="flex w-full gap-2">
                        <button type="button" onClick={() => handleAddToCart(game.id)} className="steam-btn flex-1 rounded-md px-4 py-2 text-sm ">
                          加入購物車
                        </button>
                        <button type="button" onClick={() => handleRemoveFromWishlist(game.id)} className="rounded-md border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-[#ffd6d6] transition hover:bg-[#65313d] ">
                          移除
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}

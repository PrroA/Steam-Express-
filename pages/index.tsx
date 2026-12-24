import { useEffect, useState, useMemo, useCallback } from 'react';
import { FiSearch } from 'react-icons/fi';
import Link from 'next/link';
import { Carousel } from '../components/Carousel';
import { GameCard } from '../components/GameCard';
import { AiRecommendationSection } from '../components/home/AiRecommendationSection';
import { fetchGames as fetchGamesList } from '../services/storeService';
import { usePlayer } from '../hooks/usePlayer';
import { BudgetPlanner } from '../components/home/BudgetPlanner';
import type { Game } from '../types/domain';


const compareStorageKey = 'compareGameIds';

function parsePrice(priceText?: string) {
  return parseFloat((priceText || '$0').replace('$', '')) || 0;
}

export default function Home() {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState('default');
  const [priceRange, setPriceRange] = useState('all');
  const [comparedIds, setComparedIds] = useState<number[]>([]);
  const player = usePlayer(games);

  const [failed, setFailed] = useState(false);
  const fetchGames = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const data = await fetchGamesList();
      setGames(data);
    } catch (error) {
      setFailed(true);
      console.error('商品載入失敗:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchGames();
  }, [fetchGames]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(compareStorageKey);
      const ids = raw ? JSON.parse(raw) : [];
      if (Array.isArray(ids)) {
        setComparedIds(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id)).slice(0, 3));
      }
    } catch {
      setComparedIds([]);
    }
  }, []);



  const filteredGames = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    const nextGames = games.filter((game) => {
      if (!game.name.toLowerCase().includes(query)) return false;
      const price = parsePrice(game.price);
      if (priceRange === 'under20') return price < 20;
      if (priceRange === '20to50') return price >= 20 && price <= 50;
      if (priceRange === '50plus') return price > 50;
      return true;
    });

    if (sortOrder === 'low-to-high') {
      return [...nextGames].sort((a, b) => parsePrice(a.price) - parsePrice(b.price));
    }

    if (sortOrder === 'high-to-low') {
      return [...nextGames].sort((a, b) => parsePrice(b.price) - parsePrice(a.price));
    }

    return nextGames;
  }, [games, priceRange, sortOrder, searchQuery]);

  const hasActiveFilters = searchQuery.trim() !== '' || sortOrder !== 'default' || priceRange !== 'all';



  const clearFilters = useCallback(() => {
    setSearchQuery('');
    setSortOrder('default');
    setPriceRange('all');
  }, []);

  const handleToggleCompare = useCallback((id: number) => {
    setComparedIds((previous) => {
      const next = previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id].slice(-3);
      localStorage.setItem(compareStorageKey, JSON.stringify(next));
      return next;
    });
  }, []);

  return (
    <main className="steam-shell shop-home">
      {loading ? <div className="spot-inner animate-pulse bg-white/5" aria-hidden /> : <Carousel games={games} />}
      <section className="shop-width shop-list">
        {games.length > 0 && <BudgetPlanner key={player.accountKey} player={player} />}
        <AiRecommendationSection
          items={hasActiveFilters ? [] : player.recommendations}
          comparedIds={comparedIds}
          onToggleCompare={handleToggleCompare}
        />
        <div id="games" className="shop-toolbar">
          <h2>探索遊戲 <span aria-live="polite">{loading ? '' : filteredGames.length + ' 款'}</span></h2>
          <div className="shop-filters">
            <label className="shop-search">
              <FiSearch />
              <input id="game-search" aria-label="搜尋遊戲名稱"
                type="search"
                placeholder="搜尋遊戲名稱..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                className="w-full rounded-md border border-[#66c0f444] bg-[#162737] px-4 py-2.5 text-sm text-[#d8e6f3] placeholder:text-[#89a8bf] focus:border-[#66c0f4aa] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="sr-only">排序</span>
              <select
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
                className="w-full rounded-md border border-[#66c0f444] bg-[#162737] px-4 py-2.5 text-sm text-[#d8e6f3] focus:border-[#66c0f4aa] focus:outline-none"
              >
                <option value="default">預設排序</option>
                <option value="low-to-high">價格低到高</option>
                <option value="high-to-low">價格高到低</option>
              </select>
            </label>
            <label className="block">
              <span className="sr-only">價格</span>
              <select
                value={priceRange}
                onChange={(event) => setPriceRange(event.target.value)}
                className="w-full rounded-md border border-[#66c0f444] bg-[#162737] px-4 py-2.5 text-sm text-[#d8e6f3] focus:border-[#66c0f4aa] focus:outline-none"
              >
                <option value="all">全部價格</option>
                <option value="under20">低於 $20</option>
                <option value="20to50">$20 - $50</option>
                <option value="50plus">高於 $50</option>
              </select>
            </label>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="mb-4 flex justify-end">
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-md border border-[#66c0f455] bg-[#1b2f44] px-3 py-2 text-sm font-semibold text-[#d8e6f3] transition hover:bg-[#24384d]"
            >
              清除篩選
            </button>
          </div>
        )}

        {comparedIds.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#66c0f433] bg-[#102131] px-4 py-3 text-sm text-[#d8e6f3]">
            <span>
              已選擇 {comparedIds.length} 款商品
              {comparedIds.length < 2 ? '，再選一款就能開始比較。' : '，可以前往比較頁看差異。'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(compareStorageKey);
                  setComparedIds([]);
                }}
                className="rounded-md border border-[#66c0f455] px-3 py-2 text-xs font-bold text-[#bfe4fb] transition hover:bg-[#1a3044]"
              >
                清除
              </button>
              <Link
                href="/compare"
                className={`rounded-md px-3 py-2 text-xs font-bold transition ${
                  comparedIds.length >= 2
                    ? 'border border-[#8bc53f88] bg-[#263f2b] text-[#e7f8d8] hover:bg-[#315337]'
                    : 'pointer-events-none border border-[#66c0f433] bg-[#162737] text-[#7895aa]'
                }`}
              >
                前往比較
              </Link>
            </div>
          </div>
        )}

        {failed ? <div className="py-12 text-center">商品載入失敗，<button className="underline" onClick={fetchGames}>重新載入</button></div> : loading ? (
          <div className="steam-panel flex min-h-44 items-center justify-center rounded-xl p-10">
            <div className="flex flex-col items-center">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#66c0f4] border-t-transparent" />
              <p className="mt-3 text-sm text-[#9eb4c8]">正在載入商品...</p>
            </div>
          </div>
        ) : (
          <div className="shop-grid">
            {filteredGames.length === 0 ? (
              <div className="steam-panel col-span-full rounded-xl p-10 text-center text-[#9eb4c8]">
                <p>找不到符合條件的商品。</p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-3 rounded-md border border-[#66c0f455] bg-[#1b2f44] px-4 py-2 text-sm font-semibold text-[#d8e6f3] transition hover:bg-[#24384d]"
                  >
                    回到全部商品
                  </button>
                )}
              </div>
            ) : (
              filteredGames.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  onToggleCompare={handleToggleCompare}
                  isCompared={comparedIds.includes(game.id)}
                />
              ))
            )}
          </div>
        )}


      </section>
    </main>
  );
}

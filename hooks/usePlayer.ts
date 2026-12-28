import { useEffect, useMemo, useState } from 'react';
import { genreNames, tags, offer, type Genre, type PickItem } from '../backend/planner';
import { parseTokenPayload, isTokenExpired, memberStorageKey } from '../utils/authToken';
import { apiClient, authHeader } from '../services/apiClient';
import { fetchOrders } from '../services/orderService';
import { fetchCart } from '../services/cartService';
import { buildAiRecommendations } from '../services/aiRecommendationService';
import type { Game } from '../types/domain';

type Settings = { enabled: boolean; favorites: Genre[]; views: number[] };
const initial: Settings = { enabled: true, favorites: [], views: [] };

function identity() {
  const token = localStorage.getItem('token');
  const user = parseTokenPayload(token);
  const id = user?.id && !isTokenExpired(user) ? user.id : null;
  return { key: memberStorageKey('player'), token: id ? token : null };
}

function read(key: string): Settings {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    return {
      enabled: data.enabled !== false,
      favorites: genreNames.filter((name) => data.favorites?.includes(name)),
      views: Array.isArray(data.views) ? data.views.slice(0, 12) : [],
    };
  } catch {
    return initial;
  }
}

export function rememberView(id: number) {
  const { key } = identity();
  const data = read(key);
  if (data.enabled)
    localStorage.setItem(
      key,
      JSON.stringify({
        ...data,
        views: [id, ...data.views.filter((value) => value !== id)].slice(0, 12),
      })
    );
}

const empty = { cart: [] as number[], owned: [] as number[], wishes: [] as number[] };

export function usePlayer(games: Game[]) {
  const [account, setAccount] = useState({ key: '', token: null as string | null });
  const [settings, setSettings] = useState(initial);
  const [history, setHistory] = useState(empty);
  const [warning, setWarning] = useState('');

  useEffect(() => {
    function sync() {
      const next = identity();
      setAccount((old) => (old.token === next.token && old.key === next.key ? old : next));
      setSettings(read(next.key));
    }
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener('auth-user-updated', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('auth-user-updated', sync);
    };
  }, []);

  useEffect(() => {
    const { token } = account;
    setHistory(empty);
    setWarning('');
    if (!token || !settings.enabled) return;
    let active = true;
    Promise.all([
      fetchCart(token),
      fetchOrders(token),
      apiClient.get<Game[]>('/wishlist', { headers: authHeader(token) }),
    ])
      .then(([cart, orders, wishlist]) => {
        if (active)
          setHistory({
            cart: cart.map((g) => g.id),
            owned: orders
              .filter((order) => order.status === 'paid')
              .flatMap((o) => o.items.map((g) => g.id)),
            wishes: wishlist.data.map((g) => g.id),
          });
      })
      .catch(() => {
        if (active) setWarning('會員紀錄暫時無法載入，僅使用本機偏好。');
      });
    return () => {
      active = false;
    };
  }, [account, settings.enabled]);

  function save(next: Settings) {
    if (identity().key !== account.key) return;
    try {
      localStorage.setItem(account.key, JSON.stringify(next));
      setSettings(next);
    } catch {
      setWarning('無法儲存偏好，請檢查瀏覽器設定。');
    }
  }

  const data = useMemo(() => {
    const { owned, wishes, cart } = settings.enabled ? history : empty;
    const views = settings.enabled ? settings.views : [];
    const favorites = settings.enabled ? settings.favorites : [];
    const signals = games.map((game) => ({
      tags: tags(game.description),
      weight:
        Number(views.includes(game.id)) +
        2 * Number(wishes.includes(game.id)) +
        3 * Number(owned.includes(game.id)) +
        2 * Number(cart.includes(game.id)),
    }));
    const interests = genreNames
      .map((name) => ({
        name,
        weight: signals.reduce((sum, s) => sum + (s.tags.includes(name) ? s.weight : 0), 0),
      }))
      .filter((s) => s.weight)
      .sort((a, b) => b.weight - a.weight);
    const ranked = buildAiRecommendations({
      games: games.filter((g) => !owned.includes(g.id) && !cart.includes(g.id)),
      recentlyViewedGames: [],
      limit: games.length,
      preference: {
        recentlyViewedIds: views,
        wishlistIds: wishes,
        averagePrice: 0,
        topKeywords: [],
      },
    });
    const pool: PickItem[] = [];
    for (const { game, score, reasons } of ranked) {
      const item = offer(game);
      if (!item) continue;
      const labels = tags(game.description);
      const favorite = favorites.find((name) => labels.includes(name));
      const related = interests.find((s) => labels.includes(s.name));
      const reason = favorite
        ? '符合你選的「' + favorite + '」'
        : wishes.includes(game.id) || views.includes(game.id)
          ? reasons[0]
          : related
            ? '你常關注「' + related.name + '」類遊戲'
            : '符合預算，且目前有貨';
      pool.push({
        ...item,
        reason,
        score: score + (favorite ? 50 : 0) + Math.min(24, (related?.weight || 0) * 4),
      });
    }
    pool.sort((a, b) => b.score - a.score || a.cost - b.cost);
    const recommendations = pool
      .filter((p) => p.score > 40)
      .slice(0, 3)
      .map((p) => ({
        game: p.game,
        score: p.score,
        reasons: [p.reason],
      }));
    return { interests, pool, recommendations };
  }, [games, settings, history]);

  return { ...data, settings, save, warning, member: !!account.token, accountKey: account.key };
}

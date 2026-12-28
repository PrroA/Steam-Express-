import { useRecommendationFeedback } from './useRecommendationFeedback';
import { buildPlayerPicks, type Settings, type PlayerHistory } from '../services/playerPicks';
import { useEffect, useMemo, useState } from 'react';
import { genreNames } from '../backend/planner';
import { parseTokenPayload, isTokenExpired, memberStorageKey } from '../utils/authToken';
import { apiClient, authHeader } from '../services/apiClient';
import { fetchOrders } from '../services/orderService';
import { fetchCart } from '../services/cartService';
import type { Game } from '../types/domain';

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

const empty: PlayerHistory = { cart: [], owned: [], wishes: [] };

export function usePlayer(games: Game[]) {
  const controls = useRecommendationFeedback();
  const { feedback, ready } = controls;
  const [account, setAccount] = useState({ key: '', token: null as string | null });
  const [settings, setSettings] = useState(initial);
  const [history, setHistory] = useState<(PlayerHistory & { owner: string }) | null>(null);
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
    setHistory(null);
    setWarning('');
    if (!token) return;
    let active = true;
    Promise.all([
      fetchCart(token),
      fetchOrders(token),
      settings.enabled
        ? apiClient.get<Game[]>('/wishlist', { headers: authHeader(token) })
        : Promise.resolve({ data: [] as Game[] }),
    ])
      .then(([cart, orders, wishlist]) => {
        if (active)
          setHistory({
            owner: token,
            cart: cart.map((g) => g.id),
            owned: orders
              .filter((order) => order.status === 'paid')
              .flatMap((o) => o.items.map((g) => g.id)),
            wishes: wishlist.data.map((g) => g.id),
          });
      })
      .catch(() => {
        if (active) setWarning('暫時無法載入推薦，請稍後再試。');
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

  const available = Boolean(account.key) && (!account.token || (ready && history?.owner === account.token));
  const data = useMemo(
    () => buildPlayerPicks(available ? games : [], settings, account.token && available ? history : empty, feedback),
    [games, settings, history, feedback, available, account.token]
  );

  return { ...data, controls, settings, save, warning: controls.error || warning, member: !!account.token, accountKey: account.key };
}

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../../types/domain';
import { fetchGames } from '../../services/storeService';
import { cents, parseRequest, plan, tags, type Genre } from '../../backend/planner';
import { apiClient, authHeader } from '../../services/apiClient';
import { usePlayer } from '../../hooks/usePlayer';

const money = (value: number) => '$' + (value / 100).toFixed(2);

export function BudgetPlanner() {
  const [games, setGames] = useState<Game[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const player = usePlayer(games);

  useEffect(() => {
    if (status !== 'loading') return;
    let active = true;
    fetchGames().then(items => {
      if (!active) return;
      setGames(items);
      setStatus('ready');
    }).catch(() => { if (active) setStatus('failed'); });
    return () => { active = false; };
  }, [status]);

  if (status === 'loading') return <p role="status">正在整理遊戲清單…</p>;
  if (status === 'failed') return (
    <p role="alert">暫時無法取得遊戲清單。<button onClick={() => setStatus('loading')}>再試一次</button></p>
  );
  return <BundleForm key={player.accountKey} player={player} />;
}

function BundleForm({ player }: { player: ReturnType<typeof usePlayer> }) {
  const [query, setQuery] = useState('');
  const [budget, setBudget] = useState('60');
  const [count, setCount] = useState(2);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<number[]>([]);
  const [message, setMessage] = useState('');
  const [suggestion, setSuggestion] = useState<Genre>();
  const [notice, setNotice] = useState('');
  const [parsing, setParsing] = useState(false);
  const request = useMemo(() => parseRequest(query), [query]);
  const include = useMemo(
    () => (suggestion ? [suggestion] : request.include),
    [suggestion, request]
  );
  async function interpret() {
    setParsing(true);
    try {
      const response = await fetch('/api/ai-search-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      const genre = tags(data.genreKeyword === '開放' ? '開放世界' : data.genreKeyword || '')[0];
      if (data.source !== 'openai' || !genre || request.exclude.includes(genre)) {
        setNotice('未取得額外類型，沿用本機解析。');
      } else {
        setSuggestion(genre);
        setIndex(0);
        setNotice('AI 建議類型：' + genre);
      }
    } catch {
      setNotice('AI 暫時無法使用，沿用本機解析。');
    } finally {
      setParsing(false);
    }
  }
  const limit = cents(budget);
  const bundles = useMemo(
    () =>
      plan(
        player.pool.filter((p) => {
          const labels = tags(p.game.description);
          return (
            !added.includes(p.game.id) &&
            include.every((name) => labels.includes(name)) &&
            !request.exclude.some((name) => labels.includes(name))
          );
        }),
        limit,
        count
      ),
    [player.pool, request, include, added, limit, count]
  );
  const bundle = bundles[index] || bundles[0];

  async function add() {
    setBusy(true);
    try {
      const items = bundle.items.map((p) => ({
        id: p.game.id,
        cost: p.cost,
        variantId: p.variant?.id,
      }));
      await apiClient.post(
        '/cart/bundle',
        { items, budget: limit },
        { headers: authHeader(localStorage.getItem('token')) }
      );
      setAdded((old) => [...old, ...items.map((i) => i.id)]);
      setMessage('已加入購物車，可繼續規劃其他遊戲。');
      setIndex(0);
    } catch {
      setMessage('無法加入整組，請確認登入狀態、庫存與購物車後重新整理。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="player-tools" aria-label="按預算配遊戲">
      <fieldset disabled={busy || parsing} className="grid min-w-0 gap-3">
        <label>
          想玩什麼？
          <input
            type="text"
            value={query}
            maxLength={100}
            placeholder="例如：60 美元買兩款 RPG，不要恐怖"
            onChange={(e) => {
              const value = e.target.value;
              setQuery(value);
              setSuggestion(undefined);
              setNotice('');
              const intent = parseRequest(value);
              if (intent.budget !== undefined) setBudget(intent.budget);
              if (intent.count !== undefined) setCount(intent.count);
              setIndex(0);
            }}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            本組預算（$）
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={budget}
              onChange={(e) => {
                setBudget(e.target.value);
                setIndex(0);
              }}
            />
          </label>
          <label>
            遊戲款數
            <select
              value={count}
              onChange={(e) => {
                setCount(Number(e.target.value));
                setIndex(0);
              }}
            >
              {![1, 2, 3].includes(count) && <option value={count}>請選 1 至 3 款</option>}
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n} 款
                </option>
              ))}
            </select>
          </label>
        </div>
        {query.trim() && !request.include.length && (
          <div>
            <button onClick={interpret}>{parsing ? '解析中…' : '請 AI 判斷類型'}</button>
            <span role="status" className="ml-2 text-sm">
              {notice}
            </span>
          </div>
        )}
        <p className="text-sm text-zinc-400">
          類型：{include.join('、') || '不限'}　排除：{request.exclude.join('、') || '無'}
          。依商品描述篩選，採最低價有貨版本。
        </p>
        {player.warning && <p>{player.warning}</p>}
        <div role="status">
          {message} {added.length > 0 && <Link href="/cart">查看購物車</Link>}
        </div>
        {!(limit > 0) ? (
          <p>請輸入大於零、最多兩位小數的預算。</p>
        ) : !bundle ? (
          <p>沒有符合的組合，請調整預算、款數或類型。</p>
        ) : (
          <>
            {bundle.items.map(({ game, variant, cost, reason }) => (
              <div
                key={game.id}
                className="flex items-center justify-between gap-3 border-t border-white/10 pt-3"
              >
                <div>
                  <Link href={'/game/' + game.id}>{game.name}</Link>
                  <p className="text-xs text-zinc-400">
                    {variant?.name && variant.name + ' · '}{reason}
                  </p>
                </div>
                <strong>{money(cost)}</strong>
              </div>
            ))}
            <p aria-live="polite" className="text-lg font-bold">
              合計 {money(bundle.total)}　剩餘 {money(limit - bundle.total)}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {player.member ? (
                <button className="primary" onClick={add}>
                  {busy ? '加入中…' : '整組加入購物車'}
                </button>
              ) : (
                <Link href="/login">登入後加入購物車</Link>
              )}
              {bundles.length > 1 && (
                <button onClick={() => setIndex((index + 1) % bundles.length)}>換一組</button>
              )}
              {player.member && <Link href="/profile#preferences">調整偏好</Link>}
            </div>
          </>
        )}
      </fieldset>
    </section>
  );
}

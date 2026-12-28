import { AssistantMemory } from './AssistantMemory';
import { FeedbackSelect } from './FeedbackSelect';
import { useEffect, useState } from 'react';
import { genreNames } from '../backend/planner';
import { usePlayer } from '../hooks/usePlayer';
import { fetchGames } from '../services/storeService';
import type { Game } from '../types/domain';

export function PlayerPreferences() {
  const [games, setGames] = useState<Game[]>([]);
  const [failed, setFailed] = useState(false);
  const { controls, interests, settings, save, warning, member, accountKey } = usePlayer(games);
  useEffect(() => {
    fetchGames()
      .then(setGames)
      .catch(() => setFailed(true));
  }, []);
  if (!member) return null;
  const { favorites, enabled } = settings;
  return (
    <section id="preferences" className="player-tools mb-8 scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">我的遊戲偏好</h2>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={() => save({ ...settings, enabled: !enabled })}
          />{' '}
          首頁個人化
        </label>
      </div>
      <p className="my-3 text-sm text-zinc-400">
        首頁偏好與近期瀏覽只存於這台裝置。開啟時也參考願望清單、購物車與已付款訂單。
      </p>
      {enabled && (
        <>
          <div className="flex flex-wrap gap-2">
            {genreNames.map((name) => (
              <button
                key={name}
                aria-pressed={favorites.includes(name)}
                onClick={() =>
                  save({
                    ...settings,
                    favorites: favorites.includes(name)
                      ? favorites.filter((n) => n !== name)
                      : [...favorites, name],
                  })
                }
              >
                {name}
              </button>
            ))}
          </div>
          <p className="my-4 text-sm">
            {failed
              ? '商品資料暫時無法載入。'
              : interests.length
                ? '近期互動最多的類型：' +
                  interests
                    .slice(0, 3)
                    .map((i) => i.name)
                    .join('、')
                : '還沒有足夠的互動，可以先選喜歡的類型。'}
          </p>
        </>
      )}
      <button
        disabled={!favorites.length && !settings.views.length}
        onClick={() => save({ enabled, favorites: [], views: [] })}
      >
        清除本機推薦偏好與瀏覽紀錄
      </button>
      {Object.keys(controls.feedback).length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer">管理推薦回饋（{Object.keys(controls.feedback).length}）</summary>
          {Object.keys(controls.feedback).map(key => {
            const id = Number(key);
            const name = games.find(game => game.id === id)?.name || '遊戲 #' + key;
            return (
              <div className="flex items-center justify-between gap-2 py-1" key={key}>
                {name}
                <FeedbackSelect gameId={id} name={name} controls={controls} />
              </div>
            );
          })}
        </details>
      )}
      <AssistantMemory key={accountKey} />
      <p role="status">{warning}</p>
    </section>
  );
}

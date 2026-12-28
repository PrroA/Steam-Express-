import { useEffect, useState } from 'react';
import { apiClient, authHeader } from '../services/apiClient';
import { parseTokenPayload } from '../utils/authToken';
import { choices, type Memory } from '../backend/assistantMemory';

const path = '/assistant-memory';

export function AssistantMemory() {
  const [token] = useState(() => localStorage.getItem('token'));
  const [preference, setPreference] = useState('');
  const [budget, setBudget] = useState('');
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');
  const demo = parseTokenPayload(token)?.username === 'demo_user';

  useEffect(() => {
    if (!token || demo) return;
    const controller = new AbortController();
    apiClient.get<Memory | null>(path, { headers: authHeader(token), signal: controller.signal })
      .then(({ data }) => {
        setPreference(data?.preference ?? '');
        setBudget(data?.budget?.toString() ?? '');
      })
      .catch(() => setStatus('暫時無法讀取偏好，請重新整理。'))
      .finally(() => setBusy(false));
    return () => controller.abort();
  }, [token, demo]);

  if (!token || demo) return null;
  async function save(clear: boolean) {
    if (token !== localStorage.getItem('token')) return;
    setBusy(true);
    setStatus('');
    try {
      const headers = authHeader(token);
      if (clear) {
        await apiClient.delete(path, { headers });
        setPreference('');
        setBudget('');
      } else {
        await apiClient.put(path, { preference, budget: budget ? Number(budget) : null }, { headers });
      }
      setStatus(clear ? '已清除 AI 推薦偏好。' : '已記住，下次推薦時會參考這些條件。');
    } catch {
      setStatus('偏好未更新，請稍後再試。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-4">
      <summary className="cursor-pointer">AI 推薦偏好</summary>
      <p className="my-3 text-sm text-zinc-400">儲存後會跟著你的帳號。聊天時另有指定，就以當次需求為準。</p>
      <fieldset disabled={busy} className="flex flex-wrap items-center gap-3" onChange={() => setStatus('')}>
        <label>類型 <select className="bg-zinc-900 p-2" value={preference} onChange={e => setPreference(e.target.value)}>
          {choices.map(name => <option key={name} value={name}>{name || '不限'}</option>)}
        </select></label>
        <label>預算上限（美元） <input className="w-24 bg-zinc-900 p-2" type="number" min="1" max="9999"
          placeholder="不限" value={budget} onChange={e => setBudget(e.target.value)} /></label>
        <button type="button" disabled={budget ? !Number.isInteger(+budget) || +budget < 1 || +budget > 9999 : !preference}
          onClick={() => save(false)}>記住偏好</button>
        <button type="button" onClick={() => save(true)}>清除偏好</button>
      </fieldset>
      <p role="status">{busy ? '處理中…' : status}</p>
    </details>
  );
}

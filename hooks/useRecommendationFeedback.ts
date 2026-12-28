import { useEffect, useRef, useState } from 'react';
import { apiClient, authHeader } from '../services/apiClient';
import type { Choice, Feedback } from '../backend/recommendationFeedback';

export function useRecommendationFeedback() {
  const [feedback, setFeedback] = useState<Feedback>({});
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const owner = useRef<string | null>(null);
  useEffect(() => {
    let version = 0;
    function load() {
      const token = localStorage.getItem('token');
      const request = ++version;
      owner.current = token;
      setReady(false);
      setPending(false);
      setError('');
      setFeedback({});
      if (!token) return;
      apiClient.get<Feedback>('/recommendation-feedback', { headers: authHeader(token) })
        .then(({ data }) => {
          if (version !== request) return;
          setFeedback(data);
          setReady(true);
        })
        .catch(() => {
          if (version === request) setError('暫時無法載入推薦偏好，請稍後再試。');
        });
    }
    function sync(event: StorageEvent) {
      if (!event.key || event.key === 'token') load();
    }
    load();
    window.addEventListener('auth-user-updated', load);
    window.addEventListener('storage', sync);
    return () => {
      version++;
      owner.current = null;
      window.removeEventListener('auth-user-updated', load);
      window.removeEventListener('storage', sync);
    };
  }, []);

  async function change(gameId: number, choice: Choice | null) {
    const token = owner.current;
    if (!ready || pending || !token || token !== localStorage.getItem('token')) return;
    setPending(true);
    setError('');
    try {
      await apiClient.put('/recommendation-feedback/' + gameId, { choice }, { headers: authHeader(token) });
      if (token !== owner.current) return;
      const next = { ...feedback };
      if (choice) next[gameId] = choice;
      else delete next[gameId];
      setFeedback(next);

    } catch {
      if (token === owner.current) setError('偏好沒有儲存成功，請再試一次。');
    } finally {
      if (token === owner.current) setPending(false);
    }
  }
  return { feedback, ready, pending, error, change };
}

export type FeedbackControls = ReturnType<typeof useRecommendationFeedback>;

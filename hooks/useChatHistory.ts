import { useEffect, useRef, useState } from 'react';
import { apiClient, authHeader } from '../services/apiClient';
import { isTokenExpired, memberStorageKey, parseTokenPayload } from '../utils/authToken';
import type { ResumeChat, Thread, Transcript, Turn } from '../types/chatHistory';

function memberToken() {
  const token = localStorage.getItem('token');
  const user = parseTokenPayload(token);
  return user?.id && !isTokenExpired(user) && !/^demo_(user|[0-9a-f-]{36})$/i.test(user.username ?? '') ? token : null;
}

const path = '/chat/history';
type Restore = (data?: Transcript) => void;

export function useChatHistory(restore: Restore) {
  const callback = useRef(restore);
  callback.current = restore;
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selected, setSelected] = useState<Thread | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [enabled, setEnabled] = useState(false);
  const owner = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);

  function select(thread: Thread | null, data?: Transcript) {
    setSelected(thread);
    callback.current(data);
    try {
      sessionStorage.setItem(memberStorageKey('chat'), thread?.id ?? 'new');
    } catch { /* Session storage is optional. */ }
  }

  async function run(task: (options: { headers: Record<string, string>; signal: AbortSignal; timeout: number },
    current: () => boolean) => Promise<void>, failure: string) {
    const token = owner.current;
    if (!token || token !== memberToken()) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const current = () => !controller.signal.aborted && token === memberToken();
    setBusy(true);
    setError('');
    try {
      await task({ headers: authHeader(token), signal: controller.signal, timeout: 8000 }, current);
    } catch {
      if (current()) setError(failure);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    function load() {
      pending.current?.abort();
      const token = memberToken();
      owner.current = token;
      setEnabled(Boolean(token));
      setThreads([]);
      setSelected(null);
      setError('');
      callback.current();
      if (!token) return setBusy(false);
      void run(async (options, current) => {
        const { data } = await apiClient.get<Thread[]>(path, options);
        if (!current()) return;
        setThreads(data);
        let saved: string | null = null;
        try { saved = sessionStorage.getItem(memberStorageKey('chat')); } catch { /* Use latest. */ }
        const thread = saved ? data.find(row => row.id === saved) : data[0];
        if (!thread) return;
        const result = await apiClient.get<Transcript & Thread>(path + '/' + thread.id, options);
        if (current()) select(result.data, result.data);
      }, '暫時無法載入對話紀錄，仍可開始新對話。');
    }
    function changed(event: StorageEvent) {
      if (!event.key || event.key === 'token') load();
    }
    load();
    window.addEventListener('storage', changed);
    window.addEventListener('auth-user-updated', load);
    return () => {
      pending.current?.abort();
      window.removeEventListener('storage', changed);
      window.removeEventListener('auth-user-updated', load);
    };
  }, []);

  function open(thread: Thread | null) {
    setError('');
    if (!thread) return select(null);
    return run(async (options, current) => {
      const { data } = await apiClient.get<Transcript & Thread>(path + '/' + thread.id, options);
      if (current()) select(data, data);
    }, '無法開啟這段對話，請重新整理。');
  }

  function remove(thread: Thread) {
    if (!window.confirm('確定刪除「' + thread.title + '」？刪除後無法復原。')) return;
    return run(async (options, current) => {
      await apiClient.delete(path + '/' + thread.id, options);
      if (!current()) return;
      setThreads(rows => rows.filter(row => row.id !== thread.id));
      if (selected?.id === thread.id) select(null);
    }, '對話未刪除，請稍後再試。');
  }

  async function append(turn: Turn, resume: ResumeChat, replace: boolean) {
    let saved = false;
    await run(async (options, current) => {
      const url = selected ? path + '/' + selected.id : path;
      const { data } = await apiClient.post<Thread>(url, {
        ...turn, context: resume.context, dialogue: resume.dialogue, version: selected?.version, replace,
      }, options);
      if (!current()) return;
      saved = true;
      setSelected(data);
      setThreads(rows => [data, ...rows.filter(row => row.id !== data.id)]);
      try { sessionStorage.setItem(memberStorageKey('chat'), data.id); } catch { /* Optional. */ }
    }, '這次回覆未儲存。若曾在其他分頁更新，請重新開啟對話。');
    return saved;
  }
  return { threads, selected, busy, enabled, error, open, remove, append };
}

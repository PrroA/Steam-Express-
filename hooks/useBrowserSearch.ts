import { useEffect, useRef, useState } from 'react';

type Pending = { id: number; finish: (vector?: number[]) => void };

export function useBrowserSearch() {
  const [status, setStatus] = useState<'off' | 'loading' | 'ready' | 'failed'>('off');
  const worker = useRef<Worker | null>(null);
  const pending = useRef<Pending | null>(null);
  const sequence = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  function stop() {
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current = null;
    pending.current?.finish();
  }
  useEffect(() => stop, []);

  function toggle() {
    if (worker.current) {
      stop();
      setStatus('off');
      return;
    }
    function fail() {
      stop();
      setStatus('failed');
    }
    try {
      setStatus('loading');
      const instance = new Worker('/search-worker.js', { type: 'module' });
      worker.current = instance;
      timer.current = window.setTimeout(fail, 180000);
      instance.onerror = event => {
        event.preventDefault();
        if (worker.current === instance) fail();
      };
      instance.onmessage = ({ data }) => {
        if (worker.current !== instance) return;
        if (data.type === 'failed') return fail();
        if (data.type === 'ready') {
          window.clearTimeout(timer.current);
          setStatus('ready');
        } else if (data.type === 'result' && data.id === pending.current?.id) {
          pending.current?.finish(data.vector);
        }
      };
      instance.postMessage({ type: 'init' });
    } catch {
      fail();
    }
  }

  async function encode(text: string) {
    const instance = worker.current;
    if (!instance || status !== 'ready') return;
    const id = ++sequence.current;
    return new Promise<number[] | undefined>(resolve => {
      const timeout = window.setTimeout(() => finish(), 3000);
      function finish(vector?: number[]) {
        window.clearTimeout(timeout);
        pending.current = null;
        resolve(vector);
      }
      pending.current = { id, finish };
      instance.postMessage({ text, id });
    });
  }
  return { status, toggle, encode };
}

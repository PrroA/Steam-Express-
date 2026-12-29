// The done event carries the original JSON reply, including sources and context.
export async function readChatStream(response: Response, preview: (text: string) => void) {
  if (!response.ok) throw new Error('Chat request failed');
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return response.json();
  if (!response.body) throw new Error('Missing stream');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop()!;
      for (const frame of frames) {
        const lines = frame.split(/\r?\n/);
        const name = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
        if (!name) continue;
        const data = JSON.parse(lines.filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n'));
        if (name === 'done' && typeof data?.reply === 'string') return data;
        if (name === 'error') throw new Error('Chat interrupted');
        if (name === 'delta' && typeof data.text === 'string') {
          text += data.text;
          preview(text);
        } else if (name === 'reset') {
          text = '';
          preview(text);
        } else if (name === 'status' && typeof data.message === 'string') {
          preview(data.message);
        }
      }
      if (done) throw new Error('Incomplete chat stream');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

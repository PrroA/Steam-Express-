/** @jest-environment node */
import { readChatStream } from '../utils/readChatStream';
import { createChatStream, streamAnswer } from '../backend/chatStream';
import { EventEmitter } from 'node:events';
import type { Response as ExpressResponse } from 'express';

function response(text: string) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream' } });
}

test('reads split UTF-8, resets stale text and waits for final metadata', async () => {
  const preview = jest.fn();
  const result = await readChatStream(response(
    'event: delta\r\ndata: {"text":"嗨"}\r\n\r\nevent: reset\ndata: {}\n\n' +
    'event: delta\ndata: {"text":"你好"}\n\nevent: done\ndata: {"reply":"你好！","sources":[]}\n\n'
  ), preview);
  expect(preview.mock.calls.flat()).toEqual(['嗨', '', '你好']);
  expect(result).toEqual({ reply: '你好！', sources: [] });
  await expect(readChatStream(response('event: delta\ndata: {"text":"嗨"}\n\n'), preview)).rejects.toThrow();
  await expect(readChatStream(Response.json({ reply: '舊版' }), preview)).resolves.toEqual({ reply: '舊版' });
});

const config = { model: 'test', base: 'http://localhost', localModel: 'test' };

test('streams checked sentences from Ollama before completion and rejects unsafe continuations', async () => {
  const send = jest.fn();
  const stream = { signal: new AbortController().signal, send, finish: jest.fn() };
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(response(
    '{"message":{"content":"你好"}}\n{"message":{"content":"。"}}\n' +
    '{"message":{"content":"API error。"},"done":true}\n'
  ));
  try {
    expect(await streamAnswer(stream, null, [], 0.5, config)).toBeNull();
    expect(send).toHaveBeenCalledWith('delta', { text: '你好。' });
    expect(send).toHaveBeenLastCalledWith('reset', {});
    expect(JSON.stringify(send.mock.calls)).not.toContain('API error');
  } finally {
    fetchMock.mockRestore();
  }
});

test('disconnect aborts in-flight model request without starting another provider', async () => {
  const res = Object.assign(new EventEmitter(), { set: jest.fn(), write: jest.fn() });
  const stream = createChatStream(res as unknown as ExpressResponse);
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((_, init) =>
    new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))));
  try {
    const result = streamAnswer(stream, null, [], 0.5, config);
    res.emit('close');
    await expect(result).resolves.toBeNull();
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  } finally {
    fetchMock.mockRestore();
  }
});

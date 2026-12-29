import type { Response } from 'express';
import type OpenAI from 'openai';
import { acceptModelReply } from './customerServiceReply';

export function createChatStream(res: Response) {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  function send(event: string, data: unknown) {
    if (res.destroyed || res.writableEnded) return;
    if (!res.headersSent) {
      res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
    }
    res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
  }
  return {
    signal: controller.signal,
    send,
    finish(data: unknown) {
      if (res.statusCode >= 400) send('error', {});
      else send('done', data);
      return res.end();
    },
  };
}

export type ChatStream = ReturnType<typeof createChatStream>;

async function* ollamaLines(response: globalThis.Response) {
  if (!response.ok || !response.body) throw new Error('No model response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const part = JSON.parse(line);
        if (part.error) throw new Error('Model error');
        if (part.message?.content) yield String(part.message.content);
        if (part.done) return;
      }
      if (done) throw new Error('Incomplete model response');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function streamAnswer(
  stream: ChatStream, client: OpenAI | null, messages: OpenAI.Chat.ChatCompletionMessageParam[],
  temperature: number, config: { model: string; localModel: string; base: string; timeout?: number }
) {
  stream.send('status', { message: '正在整理回覆…' });
  for (const provider of ['openai', 'ollama'] as const) {
    if (stream.signal.aborted) return null;
    if (provider === 'openai' && !client) continue;
    const signal = AbortSignal.any([stream.signal, AbortSignal.timeout(config.timeout ?? 18000)]);
    let reply = '';
    let sent = 0;
    // Only publish complete, checked sentences. The final payload replaces the preview.
    const append = (text: string) => {
      reply += text;
      if (reply.length > 12000) throw new Error('Response too long');
      if (config.timeout || !/[。！？\n]/.test(text)) return;
      if (!acceptModelReply(reply)) throw new Error('Invalid reply');
      const end = Math.max(...['。', '！', '？', '\n'].map(c => reply.lastIndexOf(c))) + 1;
      stream.send('delta', { text: reply.slice(sent, end) });
      sent = end;
    };
    try {
      if (provider === 'openai') {
        const chunks = await client!.chat.completions.create({
          model: config.model, messages, temperature, stream: true,
        }, { signal, maxRetries: 0 });
        let complete = false;
        for await (const part of chunks) {
          const choice = part.choices[0];
          if (choice?.delta.content) append(choice.delta.content);
          if (choice?.finish_reason === 'stop') complete = true;
        }
        if (!complete) throw new Error('Incomplete model response');
      } else {
        const response = await fetch(config.base + '/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
          body: JSON.stringify({ model: config.localModel, messages, stream: true, options: { temperature } }),
        });
        for await (const text of ollamaLines(response)) append(text);
      }
      if (acceptModelReply(reply)) return { reply: reply.trim(), provider };
    } catch {
      // Fall back to the other provider or the existing catalog answer.
    }
    if (sent) stream.send('reset', {});
  }
  return null;
}

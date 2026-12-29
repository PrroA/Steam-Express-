import type { RouteDeps } from './routes/types';
import type { classifyChatIntent } from './chatIntent';

type Intent = ReturnType<typeof classifyChatIntent>;
const descriptions = {
  search_games: '依原始問題搜尋指定玩法、類型、價格或預算內的遊戲。',
  recommend_games: '根據會員偏好和遊戲庫挑選下一款遊戲。',
  show_editions: '列出問題中唯一指名的遊戲版本、價格及庫存。',
  compare_games: '比較問題中指名的兩款遊戲。',
};
type Tool = keyof typeof descriptions;
type Provider = 'ollama' | 'openai';

// No model-supplied identifiers, prices or filters. Tools use the original request.
export function allowedTools(intent: Intent, text: string, titles: number): Tool[] {
  if (/訂單|付款|退款|配送|購物車|結帳|帳號|密碼|登入|收藏|加入|信用卡|@|https?:|\d{7}|order|payment|refund|cart|checkout|password|login/i.test(text)) return [];
  if (titles === 2 && /比較|差別|差異|怎麼選|哪款|哪一款|還是|compare|versus|\bvs\b/i.test(text) && ['comparison', 'decision', 'service', 'recommendation'].includes(intent)) {
    return ['compare_games'];
  }
  if (titles === 1 && ['search', 'service', 'recommendation', 'decision'].includes(intent)) {
    return /版本|多少錢|價格|庫存|現貨|有貨|售價|price|stock|edition/i.test(text) ? ['show_editions'] : [];
  }
  if (titles || !['search', 'recommendation', 'decision'].includes(intent)) return [];
  if (/遊戲庫|買過|已購/.test(text)) return ['recommend_games'];
  if (intent === 'decision') return [];
  if (/預算|以下|以內|不超過|under|budget|不要|不想/i.test(text)) return ['search_games'];
  return ['search_games', 'recommend_games'];
}

export function parseSelection(calls: unknown, allowed: Tool[], text: string): Tool | undefined {
  if (!Array.isArray(calls) || calls.length !== 1) return;
  const fn = calls[0]?.function;
  if (!allowed.includes(fn?.name)) return;
  let args: unknown = fn.arguments;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { return; }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length !== 1 ||
      !('query' in args) || args.query !== text) return;
  return fn.name;
}

export async function selectCatalogTool(
  intent: Intent, text: string, titles: number, openai: RouteDeps['openaiClient'], signal?: AbortSignal
): Promise<{ name: Tool; provider: Provider } | undefined> {
  const provider = process.env.CATALOG_TOOL_PROVIDER;
  if (provider !== 'ollama' && provider !== 'openai') return;
  const allowed = allowedTools(intent, text, titles);
  if (!allowed.length || text.length > 500) return;
  const tools = allowed.map(name => ({
    type: 'function' as const,
    function: {
      name, description: descriptions[name],
      parameters: { type: 'object', properties: { query: { type: 'string', enum: [text] } }, required: ['query'], additionalProperties: false },
    },
  }));
  const messages = [
    { role: 'system' as const, content: 'You must call exactly one function now. Copy the entire user message verbatim into query. No other arguments. Do not ask questions.' },
    { role: 'user' as const, content: text },
  ];
  try {
    let calls: unknown;
    if (provider === 'openai') {
      if (!openai) return;
      const result = await openai.chat.completions.create({
        model: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini', messages, tools,
        tool_choice: 'required', parallel_tool_calls: false,
      }, { timeout: 5000, maxRetries: 0, signal });
      calls = result.choices[0]?.message.tool_calls;
    } else {
      const base = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
      const response = await fetch(base + '/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000),
        body: JSON.stringify({
          model: process.env.OLLAMA_TOOL_MODEL || 'qwen2.5:1.5b', messages, tools,
          stream: false, options: { temperature: 0, seed: 1, num_predict: 160 },
        }),
      });
      if (!response.ok) return;
      calls = (await response.json()).message?.tool_calls;
    }
    const name = parseSelection(calls, allowed, text);
    if (name) return { name, provider };
  } catch {
    return;
  }
}

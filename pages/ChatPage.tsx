import { greetingPrompt, smallTalk, validGreeting } from '../backend/dialogue';
import { getBrowserLanguageModelFactory } from '../utils/browserBuyingAdvice';
import { useBrowserSearch } from '../hooks/useBrowserSearch';
import { useRecommendationFeedback } from '../hooks/useRecommendationFeedback';
import { FeedbackSelect } from '../components/FeedbackSelect';
import { parseMemory, type Memory } from '../backend/assistantMemory';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';

import Link from 'next/link';
import Image from 'next/image';
import { FaHeadset, FaPaperPlane, FaStop, FaRedo } from 'react-icons/fa';
import { readChatStream } from '../utils/readChatStream';
import { buildClientPreferenceProfile } from '../utils/aiPreferenceProfile';
import type { ResumeChat } from '../types/chatHistory';
import { useChatHistory } from '../hooks/useChatHistory';
import { FaHistory, FaPlus, FaTrashAlt } from 'react-icons/fa';

function getApiBaseUrl() {
  if (process.env.NEXT_PUBLIC_API_BASE_URL) {
    return process.env.NEXT_PUBLIC_API_BASE_URL;
  }

  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return 'http://localhost:4000';
    }
  }

  return 'https://steam-express.onrender.com';
}

type ChatSource = {
  id: string;
  title: string;
  type: 'faq' | 'policy' | 'catalog' | 'order';
  score?: number;
  gameId?: number;
  price?: string;
  image?: string;
  reason?: string;
  href?: string;
};

type RagScoreBreakdown = {
  exact?: number;
  title?: number;
  content?: number;
  tags?: number;
  intent?: number;
};

type RagDebug = {
  retriever: string;
  query: string;
  matches: Array<{
    id: string;
    title: string;
    type: string;
    score: number;
    scoreBreakdown?: RagScoreBreakdown;
  }>;
};

type ProductComparisonRow = {
  gameId: number;
  name: string;
  price: string;
  stock: number;
  fit: string;
  tradeoff: string;
  href: string;
};

type CartReviewItem = {
  gameId: number;
  name: string;
  quantity: number;
  variantName?: string;
  lineTotal: string;
  advice: string;
  href: string;
};

type CartReview = {
  total: string;
  itemCount: number;
  verdict: string;
  nextStep: string;
  items: CartReviewItem[];
};

type OrderCare = {
  orderId: string;
  shortId: string;
  status: string;
  total: string;
  items: string;
  primaryAction: string;
  nextStep: string;
  canRequestRefund: boolean;
  href: string;
};

type ShoppingAgentStep = {
  id: string;
  title: string;
  status: 'done' | 'suggested' | 'blocked';
  detail: string;
  href?: string;
  gameId?: number;
};

type ShoppingAgentPlan = {
  goal: string;
  summary: string;
  nextHref?: string;
  steps: ShoppingAgentStep[];
};

type ChatMessage = {
  choices?: string[];
  id: string;
  role: 'user' | 'assistant';
  text: string;
  status?: 'grounded' | 'general' | 'unavailable' | 'account';
  sources?: ChatSource[];
  comparison?: ProductComparisonRow[];
  cartReview?: CartReview;
  orderCare?: OrderCare;
  agentPlan?: ShoppingAgentPlan;
  debug?: RagDebug;
};

const quickPrompts = [
  { label: '推薦遊戲', prompt: '推薦一款適合我的遊戲' },
  { label: '比較遊戲', prompt: '幫我找 30 美元以下的 RPG，並加入比較' },
  { label: '付款方式', prompt: '怎麼付款？' },
  { label: '查詢訂單', prompt: '查詢我的訂單狀態' },
];

function createMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getStatusLabel(message: ChatMessage) {
  if (message.status === 'account') return '根據你的訂單回答';
  if (message.status === 'grounded') return '根據商城資料回答';
  if (message.status === 'unavailable') return '目前先用客服建議回覆';
  return '一般客服回覆';
}

function getSourceTypeLabel(type: ChatSource['type']) {
  if (type === 'catalog') return '商品資料';
  if (type === 'policy') return '商城規則';
  if (type === 'order') return '你的訂單';
  return '客服說明';
}

async function browserGreeting(text: string, last?: string) {
  const model = getBrowserLanguageModelFactory();
  if (!model?.availability) return;
  const generate = async () => {
    if (await model.availability?.() !== 'available') return;
    const session = await model.create();
    try {
      const reply = (await session.prompt(greetingPrompt + '\n客人：' + text)).trim();
      if (validGreeting(reply, last)) return reply;
    } finally {
      session.destroy?.();
    }
  };
  let timer: number | undefined;
  try {
    return await Promise.race([generate(), new Promise<undefined>(resolve => {
      timer = window.setTimeout(() => resolve(undefined), 1800);
    })]);
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}

function getAuthHeader() {
  if (typeof window === 'undefined') return {};
  const token = window.localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function isLocalHost() {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function getCatalogSources(sources?: ChatSource[]) {
  return (sources || []).filter((source) => source.type === 'catalog' && source.gameId);
}

function getSupportSources(sources?: ChatSource[]) {
  return (sources || []).filter((source) => source.type !== 'catalog' || !source.gameId);
}

const BudgetPlanner = dynamic(() => import('../components/home/BudgetPlanner').then(m => m.BudgetPlanner),
  { loading: () => <p role="status">正在開啟預算規劃…</p> });

const welcome: ChatMessage = { id: 'welcome', role: 'assistant', text: '嗨！最近有想玩的遊戲嗎？' };

export default function ChatPage() {
  const browserSearch = useBrowserSearch();
  const controls = useRecommendationFeedback();
  const [planning, setPlanning] = useState(false);
  const [opened, setOpened] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([welcome]);
  const [showHistory, setShowHistory] = useState(false);
  const [isReplying, setIsReplying] = useState(false);
  const [preview, setPreview] = useState('');
  const active = useRef<AbortController | null>(null);
  const conversation = useRef<ResumeChat & { owner?: string }>({});
  const retry = useRef<{ text: string; before: typeof conversation.current; saved: boolean } | null>(null);
  const cancel = () => {
    active.current?.abort();
    active.current = null;
    setPreview('');
    setIsReplying(false);
  };
  const [suggestion, setSuggestion] = useState<{ memory: Memory; owner: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const history = useChatHistory(data => {
    cancel();
    retry.current = null;
    conversation.current = { owner: getAuthHeader().Authorization, context: data?.context, dialogue: data?.dialogue };
    setInput('');
    setSuggestion(null);
    setNotice('');
    setMessages(data ? data.turns.flatMap<ChatMessage>((turn, i) => [
      { id: 'q-' + i, role: 'user', text: turn.question },
      { id: 'a-' + i, role: 'assistant', text: turn.reply },
    ]) : [welcome]);
  });
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  async function remember() {
    if (!suggestion || saving) return;
    const { memory, owner } = suggestion;
    if (owner !== getAuthHeader().Authorization) return setSuggestion(null);
    setSaving(true);
    try {
      const response = await fetch(getApiBaseUrl() + '/assistant-memory', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: owner },
        body: JSON.stringify(memory),
      });
      if (!response.ok) throw new Error();
      if (owner !== getAuthHeader().Authorization) return;
      setSuggestion(null);
      setNotice('已記住，下次推薦會參考這些偏好。');
    } catch {
      if (owner === getAuthHeader().Authorization) setNotice('還沒存好，請再試一次。');
    } finally {
      setSaving(false);
    }
  }
  const [debugAvailable, setDebugAvailable] = useState(false);
  const [debugEnabled, setDebugEnabled] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, preview]);

  useEffect(() => {
    inputRef.current?.focus();
    setDebugAvailable(isLocalHost());
  }, []);

  const sendMessage = async (text?: string, regenerate = false) => {
    const content = (text ?? input).trim();
    if (!content || active.current || saving || history.busy) return;
    const auth = getAuthHeader();
    const before = regenerate ? retry.current?.before : conversation.current;
    if (regenerate && (!before || before.owner !== auth.Authorization)) return;
    const { context: shoppingContext, dialogue } = before?.owner === auth.Authorization ? before ?? {} : {};
    const replace = regenerate && !!retry.current?.saved;
    retry.current = { text: content, before: { owner: auth.Authorization, context: shoppingContext, dialogue }, saved: replace };
    setSuggestion(null);
    setNotice('');

    if (!regenerate) setInput('');
    setIsReplying(true);
    setPreview('');
    if (!regenerate) setMessages((previous) => [...previous, { id: createMessageId(), role: 'user', text: content }]);
    else setMessages(previous => previous[previous.length - 1]?.role === 'assistant' ? previous.slice(0, -1) : previous);

    const controller = new AbortController();
    active.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 50000);
    const current = () => active.current === controller && auth.Authorization === getAuthHeader().Authorization;
    try {
      const kind = smallTalk(content.replace(/[。！!？?~～.]+$/, '').trim());
      const browserVector = kind ? undefined : await browserSearch.encode(content);
      if (!current()) return;
      const debugQuery = debugAvailable && debugEnabled ? '?debug=1' : '';
      const response = await fetch(`${getApiBaseUrl()}/chat/rag${debugQuery}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...auth,
        },
        body: JSON.stringify({ message: content, browserVector, clientProfile: buildClientPreferenceProfile(), shoppingContext, dialogue, regenerate }),
        signal: controller.signal,
      });

      const data = await readChatStream(response, value => {
        if (current()) setPreview(value);
      });
      if (!current()) return;
      if (data.agentPlan || data.mode?.includes('shopping-agent')) retry.current = null;
      const casual = data.mode === 'small-talk';
      if (casual && !data.provider && (kind === 'hello' || kind === 'thanks' || kind === 'bye')) {
        data.reply = await browserGreeting(content, dialogue?.lastReply) || data.reply;
        if (!current()) return;
      }
      conversation.current = {
        owner: auth.Authorization, context: data.shoppingContext,
        dialogue: casual ? { pending: data.pending, lastReply: data.reply } : undefined,
      };
      const memory = parseMemory(data?.memorySuggestion);
      if (memory && auth.Authorization) setSuggestion({ memory, owner: auth.Authorization });
      const sources = Array.isArray(data?.sources) ? data.sources.slice(0, 2) : [];
      const comparison = Array.isArray(data?.comparison) ? data.comparison.slice(0, 3) : undefined;
      const cartReview = data?.cartReview && Array.isArray(data.cartReview.items) ? data.cartReview : undefined;
      const orderCare = data?.orderCare?.orderId ? data.orderCare : undefined;
      const agentPlan =
        data?.agentPlan && Array.isArray(data.agentPlan.steps) ? data.agentPlan : undefined;
      const status =
        data?.mode === 'order-status' || data?.mode === 'order-care'
          ? 'account'
          : data?.grounded
            ? 'grounded'
            : data?.mode === 'service-fallback'
              ? 'unavailable'
              : 'general';

      setMessages((previous) => [
        ...previous,
        {
          id: createMessageId(),
          role: 'assistant',
          text: data?.reply || '我暫時沒有整理出答案，你可以換個方式問我商品、付款或訂單問題。',
          status: casual ? undefined : status,
          choices: casual && Array.isArray(data.choices) ? data.choices : undefined,
          sources,
          comparison,
          cartReview,
          orderCare,
          agentPlan,
          debug: data?.debug,
        },
      ]);
      if (history.enabled && data.reply) {
        setIsReplying(false);
        const saved = await history.append({ question: content, reply: data.reply }, conversation.current, replace);
        if (current() && retry.current && saved) retry.current.saved = true;
      }
    } catch {
      if (!current()) return;
      setMessages((previous) => [
        ...previous,
        {
          id: createMessageId(),
          role: 'assistant',
          text: '目前客服助理暫時連不上。你仍然可以先逛商品、加入購物車，或到訂單中心查看狀態。',
          status: 'unavailable',
          sources: [],
        },
      ]);
    } finally {
      window.clearTimeout(timeoutId);
      if (active.current === controller) {
        active.current = null;
        setPreview('');
        setIsReplying(false);
      }
    }
  };

  return (
    <main data-testid="ai-chat-page" className="steam-shell min-h-screen px-4 py-5 md:px-6 md:py-6">
      <section className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="mt-2 flex items-center gap-2 text-2xl font-black text-[#d8e6f3] sm:text-3xl">
            <FaHeadset className="text-[#66c0f4]" aria-hidden />
            AI 購物助理
          </h1>
          <button type="button" aria-expanded={planning} aria-controls="budget-planner"
            className="rounded-md border border-zinc-600 px-3 py-2 text-sm hover:border-yellow-300"
            onClick={() => { setOpened(true); setPlanning(!planning); }}>
            {planning ? '返回對話' : '按預算配遊戲'}
          </button>
        </div>
        {!planning && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
            {history.enabled && (
              <button type="button" className="flex items-center gap-2 p-2 hover:text-white"
                aria-expanded={showHistory} aria-controls="chat-history" onClick={() => setShowHistory(!showHistory)}>
                <FaHistory aria-hidden /> 對話紀錄
              </button>
            )}
            <button type="button" disabled={history.busy || saving || isReplying} title="新增對話" aria-label="新增對話"
              className="p-2 text-sky-300 hover:text-white" onClick={() => history.open(null)}>
              <FaPlus aria-hidden />
            </button>
            <button type="button" onClick={browserSearch.toggle}
              aria-pressed={browserSearch.status === 'ready' || browserSearch.status === 'loading'}
              className="text-sky-300 hover:underline">
              {browserSearch.status === 'loading' ? '取消下載' :
                browserSearch.status === 'ready' ? '關閉語意搜尋' : '開啟語意搜尋'}
            </button>
            <span role="status" className="text-xs">
              {{ off: '首次下載約 158 MB', loading: '準備中，仍可使用一般搜尋',
                ready: '語意搜尋已開啟', failed: '暫時無法開啟，仍可使用一般搜尋' }[browserSearch.status]}
            </span>
          </div>
        )}
        <div id="budget-planner" hidden={!planning}>{opened && <BudgetPlanner />}</div>

        {!planning && messages.length === 1 && <div data-testid="chat-quick-prompts" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {quickPrompts.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => sendMessage(item.label === '推薦遊戲' && getAuthHeader().Authorization
                ? '根據我的遊戲庫推薦下一款遊戲' : item.prompt)}
              disabled={isReplying || history.busy}
              className="rounded-md border border-[#66c0f433] bg-[#11202f] px-2 py-2 text-xs font-semibold text-[#d8e6f3] transition hover:bg-[#1a3044] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {item.label}
            </button>
          ))}
        </div>}

        <div hidden={planning}>
          {history.error && <p role="alert" className="mb-2 text-sm text-amber-200">{history.error}</p>}
          <div className="flex flex-col gap-3 md:flex-row">
          {history.enabled && showHistory && (
            <aside id="chat-history" aria-label="對話紀錄" className="max-h-48 overflow-y-auto md:max-h-[680px] md:w-56 md:shrink-0">
              {!history.threads.length && <p className="p-2 text-sm text-slate-300">{history.busy ? '讀取中…' : '還沒有對話紀錄'}</p>}
              {history.threads.map(thread => (
                <div key={thread.id} className={'flex items-center rounded-md text-sm hover:bg-[#193249] ' +
                  (thread.id === history.selected?.id ? 'bg-[#21415b] text-white' : 'text-slate-300')}>
                  <button type="button" title={thread.title} disabled={history.busy || saving || isReplying}
                    aria-current={thread.id === history.selected?.id ? 'true' : undefined}
                    className="min-w-0 flex-1 truncate p-3 text-left" onClick={() => history.open(thread)}>{thread.title}</button>
                  <button type="button" title="刪除對話" aria-label={'刪除對話：' + thread.title}
                    disabled={history.busy || saving || isReplying} onClick={() => history.remove(thread)}
                    className="p-3 hover:text-red-300"><FaTrashAlt aria-hidden /></button>
                </div>
              ))}
            </aside>
          )}
          <section className="steam-panel flex min-w-0 grow h-[calc(100dvh-260px)] min-h-[500px] max-h-[720px] flex-col rounded-2xl border border-[#66c0f433] lg:h-[680px] lg:min-h-0">
            <div data-testid="chat-message-list" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-4 md:p-5">
              {messages.map((message) => {
                const isUser = message.role === 'user';
                const catalogSources = getCatalogSources(message.sources);
                const supportSources = getSupportSources(message.sources);
                return (
                  <article
                    key={message.id}
                    data-testid={isUser ? 'chat-message-user' : 'chat-message-assistant'}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[94%] rounded-2xl border px-3 py-3 text-sm leading-6 sm:max-w-[82%] sm:px-4 ${
                        isUser
                          ? 'border-[#8bc53f66] bg-[#24402b] text-[#edf8de]'
                          : 'border-[#66c0f433] bg-[#132434] text-[#d8e6f3]'
                      }`}
                    >
                      {!isUser && message.status && (
                        <p className="mb-1 text-[11px] font-bold tracking-[0.12em] text-[#8fb8d5]">
                          {getStatusLabel(message)}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap">{message.text}</p>
                      {message.choices && message === messages[messages.length - 1] && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {message.choices.map(choice => (
                            <button key={choice} type="button" disabled={isReplying || saving || history.busy}
                              className="rounded-md border border-[#66c0f455] px-3 py-1 text-[#a6dafa] hover:bg-[#21415b]"
                              onClick={() => sendMessage(choice)}>
                              {choice}
                            </button>
                          ))}
                        </div>
                      )}

                      {!isUser && message.agentPlan?.nextHref && (
                        <div data-testid="shopping-agent-plan" className="mt-3">
                          <Link href={message.agentPlan.nextHref} className="font-bold text-sky-300 hover:underline">
                            {message.agentPlan.nextHref.startsWith('/compare') ? '查看比較' :
                              message.agentPlan.nextHref.startsWith('/cart') ? '查看購物車' :
                              message.agentPlan.nextHref.startsWith('/wishlist') ? '查看願望清單' : '前往下一步'}
                          </Link>
                        </div>
                      )}

                      {!isUser && message.orderCare && (
                        <div className="mt-3 overflow-hidden rounded-lg border border-[#66c0f455] bg-[#101d2a]">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#66c0f422] px-3 py-2">
                            <p className="text-[11px] font-bold tracking-[0.12em] text-[#8fb8d5]">
                              訂單 {message.orderCare.shortId}
                            </p>
                            <span className="rounded border border-[#66c0f455] bg-[#173149] px-2 py-0.5 text-xs font-bold text-[#c7ebff]">
                              {message.orderCare.total}
                            </span>
                          </div>
                          <div className="grid gap-2 p-3 text-xs leading-5 text-[#c5dced]">
                            <div className="grid gap-2 sm:grid-cols-2">
                              <div className="rounded border border-[#66c0f422] bg-[#132434] p-2">
                                <p className="text-[#8faac0]">付款狀態</p>
                                <p className="font-bold text-[#e3f0fb]">{message.orderCare.status}</p>
                              </div>
                            </div>
                            <p className="rounded border border-[#66c0f422] bg-[#132434] p-2 text-[#9eb4c8]">
                              {message.orderCare.items}
                            </p>
                            <p className="rounded border border-[#8bc53f33] bg-[#122816] p-2 text-[#d6edce]">
                              {message.orderCare.nextStep}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={message.orderCare.href}
                                className="inline-flex rounded border border-[#66c0f455] px-2.5 py-1 text-xs font-bold text-[#bfe4fb] transition hover:bg-[#1a3044]"
                              >
                                {message.orderCare.primaryAction}
                              </Link>
                              {message.orderCare.canRequestRefund && (
                                <span className="rounded border border-[#8bc53f55] px-2.5 py-1 text-[11px] font-bold text-[#c9f0b8]">
                                  可從訂單詳情申請退款
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {!isUser && message.cartReview && (
                        <div className="mt-3 overflow-hidden rounded-lg border border-[#8bc53f55] bg-[#101d2a]">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#8bc53f33] px-3 py-2">
                            <p className="text-[11px] font-bold tracking-[0.12em] text-[#b7df9e]">購物車健檢</p>
                            <span className="rounded border border-[#8bc53f55] bg-[#18351e] px-2 py-0.5 text-xs font-bold text-[#c9f0b8]">
                              {message.cartReview.total}
                            </span>
                          </div>
                          <div className="p-3 text-xs leading-5 text-[#c5dced]">
                            <p className="font-bold text-[#e3f0fb]">{message.cartReview.verdict}</p>
                            {message.cartReview.items.length > 0 && (
                              <div className="mt-2 grid gap-2">
                                {message.cartReview.items.map((item) => (
                                  <div key={`${item.gameId}-${item.variantName || 'base'}`} className="rounded border border-[#66c0f422] bg-[#132434] p-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="font-bold text-[#e3f0fb]">
                                        {item.name}
                                        {item.variantName ? `（${item.variantName}）` : ''} x{item.quantity}
                                      </p>
                                      <span className="text-[#c9f0b8]">{item.lineTotal}</span>
                                    </div>
                                    <p className="mt-1 text-[#9eb4c8]">{item.advice}</p>
                                    <Link href={item.href} className="mt-1 inline-flex text-[11px] font-bold text-[#9bd5f8] hover:text-[#c7ebff]">
                                      查看商品
                                    </Link>
                                  </div>
                                ))}
                              </div>
                            )}
                            <p className="mt-2 rounded border border-[#8bc53f33] bg-[#122816] px-2 py-1 text-[#d6edce]">
                              {message.cartReview.nextStep}
                            </p>
                          </div>
                        </div>
                      )}

                      {!isUser && message.comparison && message.comparison.length > 0 && (
                        <div className="mt-3 overflow-hidden rounded-lg border border-[#66c0f433] bg-[#101d2a]">
                          <div className="border-b border-[#66c0f422] px-3 py-2 text-[11px] font-bold tracking-[0.12em] text-[#8fb8d5]">
                            商品差異
                          </div>
                          <div className="divide-y divide-[#66c0f422]">
                            {message.comparison.map((row) => (
                              <div key={row.gameId} className="grid gap-2 p-3 text-xs md:grid-cols-[1fr_88px_1.2fr_1.2fr]">
                                <div>
                                  <p className="font-bold text-[#e3f0fb]">{row.name}</p>
                                  <Link
                                    href={row.href}
                                    className="mt-1 inline-flex text-[11px] font-bold text-[#9bd5f8] hover:text-[#c7ebff]"
                                  >
                                    查看商品
                                  </Link>
                                </div>
                                <div className="text-[#c9f0b8]">
                                  <p className="font-bold">{row.price}</p>
                                  <p className="text-[#8faac0]">庫存 {row.stock}</p>
                                </div>
                                <p className="leading-5 text-[#c5dced]">{row.fit}</p>
                                <p className="leading-5 text-[#9eb4c8]">{row.tradeoff}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {!isUser && !message.comparison?.length && catalogSources.length > 0 && (
                        <div className="mt-3 grid gap-2">
                          {catalogSources.map((source) => (
                            <div key={source.id} className="overflow-hidden rounded-lg border border-[#66c0f433] bg-[#101d2a]">
                              <div className="flex gap-3 p-2.5">
                                {source.image && (
                                  <Image
                                    src={source.image}
                                    alt=""
                                    width={48}
                                    height={64}
                                    className="h-16 w-12 shrink-0 rounded object-cover"
                                    loading="lazy"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="truncate text-sm font-bold text-[#e3f0fb]">{source.title}</p>
                                    {source.price && (
                                      <span className="shrink-0 rounded border border-[#8bc53f55] bg-[#18351e] px-2 py-0.5 text-xs font-bold text-[#c9f0b8]">
                                        {source.price}
                                      </span>
                                    )}
                                  </div>
                                  {source.reason && (
                                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#9eb4c8]">{source.reason}</p>
                                  )}
                                  <Link
                                    href={source.href || `/game/${source.gameId}`}
                                    className="mt-2 inline-flex rounded border border-[#66c0f455] px-2.5 py-1 text-xs font-bold text-[#bfe4fb] transition hover:bg-[#1a3044]"
                                  >
                                    查看商品
                                  </Link>
                                  {source.gameId && <FeedbackSelect gameId={source.gameId} name={source.title} controls={controls} />}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {!isUser && supportSources.length > 0 && (
                        <details className="mt-3 text-xs text-[#8faac0]">
                          <summary className="cursor-pointer">參考資料</summary>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {supportSources.map((source) => (
                              <span
                                key={source.id}
                                className="rounded-full border border-[#66c0f433] bg-[#1a3044] px-2 py-1 text-[11px] text-[#c5dced]"
                              >
                                {getSourceTypeLabel(source.type)}：{source.title}
                              </span>
                            ))}
                          </div>
                        </details>
                      )}

                      {!isUser && debugEnabled && message.debug && (
                        <div className="mt-3 rounded-lg border border-[#8bc53f55] bg-[#122816] p-3 text-xs text-[#cfe8c5]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-bold tracking-[0.12em] text-[#b7df9e]">資料來源檢查</p>
                          </div>
                          <p className="mt-2 text-[#adcda5]">查詢內容：{message.debug.query}</p>
                          <div className="mt-2 space-y-2">
                            {message.debug.matches.length === 0 && (
                              <p className="text-[#adcda5]">這次沒有命中文件，使用一般客服範圍回覆。</p>
                            )}
                            {message.debug.matches.slice(0, 3).map((match) => (
                              <div key={match.id} className="rounded-md border border-[#8bc53f33] bg-[#0f2113] p-2">
                                <div className="flex flex-wrap justify-between gap-2">
                                  <span className="font-semibold text-[#e0f4d9]">{match.title}</span>
                                  <span>相關度 {match.score}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
              {isReplying && (
                <article className="flex justify-start">
                  <div className="rounded-2xl border border-[#66c0f433] bg-[#132434] px-4 py-3 text-sm text-[#9eb4c8]">
                    <span className="whitespace-pre-wrap">{preview || '讓我看看…'}</span>
                  </div>
                </article>
              )}
              {!isReplying && retry.current && (
                <button type="button" disabled={saving || history.busy} title="重新生成" aria-label="重新生成"
                  className="p-2 text-[#a6dafa] hover:text-white"
                  onClick={() => sendMessage(retry.current?.text, true)}>
                  <FaRedo aria-hidden />
                </button>
              )}
              {controls.error && <p role="alert">{controls.error}</p>}
              {suggestion && (
                <div className="flex flex-wrap items-center gap-3 text-sm text-[#d8e6f3]">
                  <span>要記住「{[suggestion.memory.preference, suggestion.memory.budget && '預算 $' + suggestion.memory.budget].filter(Boolean).join('、')}」嗎？</span>
                  <button type="button" disabled={saving} className="rounded bg-[#8bc53f] px-3 py-2 text-black" onClick={remember}>
                    {saving ? '儲存中…' : '記住'}
                  </button>
                  <button type="button" disabled={saving} onClick={() => { setSuggestion(null); setNotice('這次不儲存偏好。'); }}>這次就好</button>
                </div>
              )}
              {notice && <p role="status" className="text-sm text-[#d8e6f3]">{notice}</p>}
              <div ref={messagesEndRef} />
            </div>

            <div className="border-t border-[#66c0f433] p-3 md:p-4">
              <div className="flex gap-2">
                <input
                  data-testid="chat-input"
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder="輸入想找的遊戲、付款或訂單問題..."
                  className="min-w-0 flex-1 rounded-md border border-[#66c0f444] bg-[#162737] px-4 py-3 text-sm text-[#d8e6f3] placeholder:text-[#89a8bf] focus:border-[#66c0f4aa] focus:outline-none"
                  onKeyDown={(event) => event.key === 'Enter' && sendMessage()}
                />
                <button
                  data-testid="chat-send"
                  type="button"
                  aria-label={isReplying ? '停止生成' : '送出訊息'}
                  onClick={() => {
                    if (!isReplying) return sendMessage();
                    cancel();
                    setNotice('已停止回覆。');
                  }}
                  disabled={!isReplying && (!input.trim() || saving || history.busy)}
                  className="steam-btn inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md p-0 text-sm disabled:cursor-not-allowed disabled:opacity-60 sm:h-auto sm:w-auto sm:gap-2 sm:px-4 sm:py-3"
                >
                  {isReplying ? <FaStop aria-hidden /> : <FaPaperPlane aria-hidden />}
                  <span className="sr-only sm:not-sr-only">{isReplying ? '停止' : '送出'}</span>
                </button>
              </div>
            </div>
          </section>
          </div>

            {debugAvailable && (
              <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[#8bc53f55] bg-[#102217] p-3 text-xs text-[#d6edce]">
                <span>
                  <span className="block font-bold">顯示資料來源</span>
                  <span className="mt-1 block text-[#aacda1]">查看這次回覆參考了哪些商城資料。</span>
                </span>
                <input
                  type="checkbox"
                  checked={debugEnabled}
                  onChange={(event) => setDebugEnabled(event.target.checked)}
                  className="h-4 w-4 accent-[#8bc53f]"
                />
              </label>
            )}
        </div>
      </section>
    </main>
  );
}

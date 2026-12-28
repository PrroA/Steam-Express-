import type { classifyChatIntent } from './chatIntent';
import { isCustomerServiceQuestion } from './customerServiceReply';

type Intent = ReturnType<typeof classifyChatIntent>;
type Scores = Map<number, number>;

export function isDiscoveryRequest(message: string) {
  if (isCustomerServiceQuestion(message) || /密碼|信箱|帳戶|取消|退貨|信用卡|扣款|交易|發票|客服|儲值|@|https?:|\d{7}/i.test(message)) return false;
  return /想|希望|喜歡|扮演|體驗|一起|有沒有|能不能|想像|looking for|i want|i like/i.test(message);
}

export async function routeCatalogIntent(intent: Intent, message: string, load: () => Promise<Scores>, browser = false): Promise<{
  intent: Intent; scores?: Scores; candidates?: Scores;
}> {
  const explicit = intent === 'search' || intent === 'decision' || intent === 'recommendation';
  if (!explicit && (intent !== 'service' || !isDiscoveryRequest(message))) return { intent };
  if (browser && !explicit && !/扮演|體驗|一起|跟.{1,8}(人|隊友|朋友)|想在|希望能|喜歡在|想當|想玩/.test(message)) return { intent };
  const scores: Scores | undefined = await load().catch(() => undefined);
  if (!scores?.size || explicit) return { intent, scores };

  // Scores are (cosine similarity - 0.35) * 100. Require both relevance and separation.
  const [best, second] = [...scores.values()].sort((a, b) => b - a);
  if (second === undefined || best < 15 || best - second < (browser ? 0.5 : 4)) return { intent };
  const candidates = new Map<number, number>([...scores].filter(([, score]) => score >= 15 && best - score <= 6));
  return { intent: 'search' as const, scores, candidates };
}

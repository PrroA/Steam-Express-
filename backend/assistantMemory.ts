import { extractBudget } from './recommendations/criteria';
import { shoppingPreferences } from './shoppingConversation';

export const choices = ['', 'RPG', '開放世界', '劇情', '生存', '恐怖', '不要恐怖'];
for (const genre of choices.slice(1, 5)) choices.push(genre + '、不要恐怖');
export type Memory = { preference: string; budget: number | null };

export function detectMemory(message: string): Memory | null {
  if (/這次|這回|今天|不用記|不要記|別記|忽略偏好|朋友|送人|訂單|付款|退款|購物車|帳號|比較|願望清單/.test(message)) return null;
  const like = message.match(/(?<!不)(?:喜歡|偏好|愛玩)(?:玩)?\s*(RPG|角色扮演|開放世界|劇情|故事|生存|恐怖)/i);
  const genre = like?.[1].replace(/角色扮演|rpg/i, 'RPG').replace('故事', '劇情');
  const avoid = /(?:不喜歡|不要|不想|排除)(?:玩)?恐怖/.test(message);
  if (genre === '恐怖' && avoid) return null;
  const amount = message.match(/預算\s*(?:是|大概|約|上限|最多)?\s*\$?\s*(\d{1,4})(?![\d.]|,\d)/);
  if (!genre && !/不喜歡(?:玩)?恐怖|我的?預算|平常預算|記住/.test(message)) return null;
  if (/台幣|新臺幣|日圓|人民幣|NT\$/i.test(message)) return null;
  return parseMemory({
    preference: [genre, avoid && '不要恐怖'].filter(Boolean).join('、'),
    budget: amount ? Number(amount[1]) : null,
  });
}

export function proposeMemory(candidate: Memory, saved: Memory | null): Memory | null {
  const prior = saved?.preference.split('、') ?? [];
  const genre = candidate.preference.split('、').find(term => term && term !== '不要恐怖')
    || prior.find(term => term !== '不要恐怖' && !(term === '恐怖' && candidate.preference === '不要恐怖'));
  const avoid = genre !== '恐怖' && (candidate.preference.includes('不要恐怖') || prior.includes('不要恐怖'));
  const preference = [genre, avoid && '不要恐怖'].filter(Boolean).join('、');
  const budget = candidate.budget ?? saved?.budget ?? null;
  return preference === saved?.preference && budget === saved.budget ? null : { preference, budget };
}

export function parseMemory(input: unknown): Memory | null {
  if (!input || typeof input !== 'object') return null;
  const { preference, budget } = input as Partial<Memory>;
  if (typeof preference !== 'string' || !choices.includes(preference)) return null;
  if (budget !== null && (typeof budget !== 'number' || !Number.isInteger(budget) || budget < 1 || budget > 9999)) return null;
  return preference || budget ? { preference, budget } : null;
}

export function rememberedCriteria(message: string, memory: Memory | null) {
  if (!memory || /忽略偏好|不用偏好|不套用偏好/.test(message)) return '';
  const terms = [];
  if (memory.preference && !shoppingPreferences(message).length && !/不限類型|任何類型/.test(message))
    terms.push(memory.preference);
  if (memory.budget && extractBudget(message) == null && !/不限預算|預算不限|不看價格/.test(message))
    terms.push('預算 $' + memory.budget);
  return terms.join('、');
}

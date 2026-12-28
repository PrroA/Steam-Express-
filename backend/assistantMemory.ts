import { extractBudget } from './recommendations/criteria';
import { shoppingPreferences } from './shoppingConversation';

export const choices = ['', 'RPG', '開放世界', '劇情', '生存', '恐怖', '不要恐怖'];
export type Memory = { preference: string; budget: number | null };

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

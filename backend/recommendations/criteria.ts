import { extractInterestTerms } from './preferences';

export type ProductSearchIntent = {
  budgetMax: number | null;
  budgetLabel: string | null;
  labels: string[];
  terms: string[];
  avoidTerms: string[];
  onlyInStock: boolean;
};

export function extractBudget(message: string) {
  const normalized = message.replace(/,/g, '');
  const explicitBudget = normalized.match(/(?:預算|不超過|低於|小於|以內|budget|under|below)\s*(?:是|大概|約|around|about)?\s*\$?\s*(\d+(?:\.\d+)?)/i);
  if (explicitBudget) return Number(explicitBudget[1]);

  const dollarAmount = normalized.match(/\$\s*(\d+(?:\.\d+)?)/);
  return dollarAmount ? Number(dollarAmount[1]) : extractProductSearchIntent(message).budgetMax;
}

export function extractDecisionTerms(message: string) {
  const lowerMessage = message.toLowerCase();
  const termGroups: Array<{ label: string; terms: string[]; patterns: RegExp[] }> = [
    { label: 'RPG', terms: ['rpg', 'role', 'fantasy'], patterns: [/rpg/i, /角色|奇幻|魔幻|開放世界/] },
    { label: '開放世界', terms: ['open-world', 'open', 'world', 'adventure'], patterns: [/open[-\s]?world/i, /開放世界|冒險|探索/] },
    { label: '劇情', terms: ['story', 'legendary', 'experience'], patterns: [/story/i, /劇情|故事|沉浸/] },
    { label: '動作', terms: ['action', 'dark', 'souls'], patterns: [/action/i, /動作|戰鬥|高難度|硬派/] },
    { label: '恐怖生存', terms: ['survival', 'horror'], patterns: [/survival|horror/i, /恐怖|生存/] },
    { label: '便宜', terms: ['cheap', 'price', 'low'], patterns: [/cheap|budget/i, /便宜|低價|省錢/] },
  ];

  const matchedLabels: string[] = [];
  const matchedTerms = new Set<string>();

  for (const group of termGroups) {
    if (group.patterns.some((pattern) => pattern.test(message))) {
      matchedLabels.push(group.label);
      for (const term of group.terms) matchedTerms.add(term);
    }
  }

  for (const term of extractInterestTerms(lowerMessage)) {
    matchedTerms.add(term);
  }

  return {
    labels: matchedLabels,
    terms: Array.from(matchedTerms),
  };
}

export function extractProductSearchIntent(message: string): ProductSearchIntent {
  const lowerMessage = message.toLowerCase();
  const labels: string[] = [];
  const terms = new Set<string>();
  const avoidTerms = new Set<string>();

  const addGroup = (label: string, groupTerms: string[], patterns: RegExp[]) => {
    if (patterns.some((pattern) => pattern.test(message))) {
      labels.push(label);
      groupTerms.forEach((term) => terms.add(term));
    }
  };

  addGroup('RPG / 奇幻', ['rpg', 'fantasy', 'role'], [/rpg/i, /角色|奇幻|魔法|巫師|冒險/]);
  addGroup('開放世界 / 探索', ['open', 'world', 'adventure'], [/open[-\s]?world/i, /開放世界|探索|自由|冒險/]);
  addGroup('劇情取向', ['story', 'legendary', 'experience'], [/story/i, /劇情|故事|沉浸|敘事/]);
  addGroup('輕鬆入門', ['magical', 'experience', 'adventure'], [/新手|入門|放鬆|輕鬆|休閒/]);
  addGroup('多人 / 合作', ['online', 'multiplayer', '多人', '合作'], [/多人|合作|連線|朋友|online|multiplayer/i]);
  addGroup('恐怖 / 生存', ['horror', 'survival'], [/恐怖|生存|horror|survival/i]);

  if (/不要.*恐怖|不想.*恐怖|avoid.*horror|no horror/i.test(message)) {
    avoidTerms.add('horror');
    avoidTerms.add('survival');
  }

  for (const term of extractInterestTerms(lowerMessage)) {
    if (!['find', 'search', 'game', 'games', 'looking', 'for', 'under', 'below'].includes(term)) {
      terms.add(term);
    }
  }

  const normalized = message.replace(/,/g, '');
  let budgetMax: number | null = null;
  let budgetLabel: string | null = null;
  const budgetMatch =
    normalized.match(/(?:預算|低於|不超過|以下|under|below|max|budget)\s*\$?\s*(\d+(?:\.\d+)?)/i) ||
    normalized.match(/\$?\s*(\d+(?:\.\d+)?)\s*(?:元|美金|美元|塊)?\s*(?:以下|以內|內|under|below)/i);

  if (budgetMatch) {
    const rawBudget = Number(budgetMatch[1]);
    if (Number.isFinite(rawBudget)) {
      budgetLabel = budgetMatch[0].trim();
      budgetMax = /元|塊/.test(budgetMatch[0]) && rawBudget > 100 ? rawBudget / 30 : rawBudget;
    }
  }

  return {
    budgetMax,
    budgetLabel,
    labels,
    terms: Array.from(terms),
    avoidTerms: Array.from(avoidTerms),
    onlyInStock: /有庫存|現貨|可買|in stock|available/i.test(message),
  };
}

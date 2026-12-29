import type { Game, ShoppingContext } from '../types/backend';
import { beginnerScore } from './gameKnowledge';

const preferencePatterns = [
  /輕鬆休閒|挑戰操作|難度可調/,
  /RPG|角色扮演/i, /開放世界/i, /劇情|故事/, /生存|恐怖/, /新手|入門/, /不要恐怖|不想玩恐怖/,
];

export function shoppingPreferences(message: string) {
  message = message.replace(/(?:不喜歡|不要|不想|排除)(?:玩)?恐怖/g, '不要恐怖');
  const terms = preferencePatterns.flatMap(pattern => message.match(pattern)?.[0] ?? []);
  return terms.some(term => /不要|不想/.test(term)) ? terms.filter(term => term !== '恐怖') : terms;
}

export function readContext(value?: ShoppingContext): ShoppingContext | undefined {
  if (!Array.isArray(value?.gameIds) || value.gameIds.length > 2 ||
      !value.gameIds.every(Number.isSafeInteger) || new Set(value.gameIds).size !== value.gameIds.length ||
      !Array.isArray(value.prices) || value.prices.length !== value.gameIds.length ||
      !value.prices.every(price => typeof price === 'string' && price.length <= 24) ||
      (value.focusedId !== undefined && !value.gameIds.includes(value.focusedId)) ||
      (value.budget !== undefined && (!Number.isFinite(value.budget) || value.budget < 0)) ||
      !Array.isArray(value.preferences) || value.preferences.length > preferencePatterns.length ||
      !value.preferences.every(term => typeof term === 'string' && term.length <= 12)) return;
  return {
    gameIds: value.gameIds, prices: value.prices, focusedId: value.focusedId, budget: value.budget,
    preferences: shoppingPreferences(value.preferences.join(' ')),
  };
}

export function parseFollowUp(message: string) {
  const text = message.trim().replace(/[。！!？?]+$/, '');
  if (/^(?:請)?(?:幫我)?(?:比較|比一比|比較一下)(?:這|那|剛才的|剛剛的)?[兩二2](?:款|個)(?:遊戲|商品)?$|^這[兩2]款(?:有什麼差別|怎麼選|哪款比較好)$/.test(text)) {
    return { kind: 'compare' } as const;
  }
  if (/^(?:那|還|有沒有|有|能不能|可以|再|想要|換成|換個|更|比較)*(?:便宜|低價)(?:一點|些)?(?:的)?(?:嗎|呢)?$/.test(text)) {
    return { kind: 'cheaper' } as const;
  }
  const ref = text.match(/第([一二三123])(?:款|個|項)|這款|那款|它/);
  const index = ref?.[1] ? '一二三'.indexOf(ref[1]) + 1 || Number(ref[1]) : undefined;
  const rest = ref ? text.replace(ref[0], '') : text;
  if (/^(?:請)?(?:幫我|我要|我想)?(?:把|將)?(?:加入|放進|加到)購物車(?:吧)?$/.test(rest)) {
    return { kind: 'cart', index } as const;
  }
  if (ref && /^(?:那)?(?:適合新手|新手適合|好上手|適合入門|難不難|難度如何|可以多人玩|能多人玩|支援多人|玩多久|適合誰|怎麼樣|如何|多少錢|還有庫存|有庫存)?(?:嗎|呢)?$/.test(rest)) {
    return { kind: 'detail', index } as const;
  }
  if (/購物車/.test(text) && (ref || /不要|別|不用|先不|不想|不需要|可以|能否|如何|怎麼/.test(text))) return { kind: 'clarify' } as const;
}

export function matchesPreferences(game: Game, preferences: string[]) {
  const text = game.name + ' ' + game.description;
  return preferences.every(term => {
    if (term === '難度可調') return beginnerScore(game) > 0;
    if (term === '輕鬆休閒') return /放鬆|休閒|沒有即時操作壓力/.test(text);
    if (term === '挑戰操作') return beginnerScore(game) < 0 || /高難度|精準跳躍/.test(text);
    if (/RPG|角色扮演/i.test(term)) return /rpg|角色扮演/i.test(text);
    if (/開放世界/.test(term)) return /open[- ]world|開放世界/i.test(text);
    if (/劇情|故事/.test(term)) return /story|劇情|故事/i.test(text);
    if (/不要|不想/.test(term)) return !/horror|恐怖/i.test(text);
    if (/恐怖/.test(term)) return /horror|恐怖/i.test(text);
    if (/生存/.test(term)) return /survival|生存/i.test(text);
    return true;
  });
}

export function refineShopping(message: string, previous: ShoppingContext) {
  const text = message.trim().replace(/[。！？!?]+$/, '');
  const amount = text.match(/^(?:那)?(?:預算(?:改成|改為|調到|降到|提高到|是)?|改成|改為)\s*\$?(\d+(?:\.\d{1,2})?)\s*(?:美元|美金|元)?(?:以下|以內)?$/);
  let budget = previous.budget;
  let terms = previous.preferences;
  if (amount) budget = Number(amount[1]);
  else if (/^(?:取消預算限制|不限預算|預算不限)$/.test(text)) budget = undefined;
  else if (/^(?:不要|排除|不想玩|不要玩)恐怖(?:的|遊戲|類型)?$/.test(text)) {
    terms = [...terms.filter(term => !/恐怖/.test(term)), '不要恐怖'];
  } else if (/^(?:取消排除恐怖|恐怖也可以|恐怖也行)$/.test(text)) {
    terms = terms.filter(term => !/不要|不想/.test(term));
  } else if (/^(?:有沒有|有|想找|要)?(?:適合)?(?:新手|入門)(?:玩)?(?:的|的遊戲)?(?:嗎|呢)?$/.test(text)) {
    terms = [...terms, '新手'];
  } else if (/^(?:改成|換成|只要|只看)(?:RPG|角色扮演|開放世界|劇情|恐怖|生存)(?:的|遊戲)?$/i.test(text)) {
    const keep = terms.filter(term => /新手|入門/.test(term) || (!text.includes('恐怖') && /不要|不想/.test(term)));
    terms = [...keep, ...shoppingPreferences(text)];
  } else return;
  return { budget, preferences: shoppingPreferences(terms.join(' ')) };
}

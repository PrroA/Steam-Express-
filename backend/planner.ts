import type { Game } from '../types/backend';

export const genres = {
  RPG: /rpg|角色扮演/i,
  開放世界: /open[ -]?world|開放世界/i,
  冒險: /adventure|冒險/i,
  奇幻: /fantasy|magical|魔法|奇幻/i,
  恐怖: /horror|恐怖/i,
  動作: /action|動作/i,
  多人: /multiplayer|co-op|多人/i,
};
export type Genre = keyof typeof genres;
export const genreNames = Object.keys(genres) as Genre[];

export function tags(text: string) {
  return genreNames.filter((key) => genres[key].test(text));
}

export function cents(price: string) {
  if (!/^\$?\d+(\.\d{1,2})?$/.test(price)) return NaN;
  const value = Math.round(Number(price.replace('$', '')) * 100);
  return Number.isSafeInteger(value) ? value : NaN;
}

export function offer(game: Game) {
  if (game.isActive === false) return;
  const variant = game.variants
    ?.filter((v) => v.stock >= 1 && Number.isFinite(cents(v.price)))
    .sort((a, b) => cents(a.price) - cents(b.price))[0];
  if (game.variants?.length && !variant) return;
  const cost = cents(variant?.price ?? game.price);
  if (Number.isFinite(cost)) return { game, variant, cost };
}

export function parseRequest(query: string) {
  const text = query.replace(/[,，](?=\d{3})/g, '');
  const count = text.match(/(\d+|[一二兩三四五])\s*[款個套]/);
  const digits = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5 };
  const amount = text.replace(count?.[0] || '', '').match(/-?\d+(?:\.\d+)?/);
  const exclude: Genre[] = [];
  const positive = text.replace(
    /(?:不要|排除|不想要|不含|避開|不喜歡|no )([^，,。；\s]+)/gi,
    (_, words) => {
      exclude.push(...tags(words));
      return '';
    }
  );
  return {
    budget: amount?.[0],
    count: count ? (digits[count[1]] ?? Number(count[1])) : undefined,
    include: tags(positive),
    exclude,
  };
}

export type PickItem = NonNullable<ReturnType<typeof offer>> & { score: number; reason: string };
export type Bundle = { items: PickItem[]; total: number; score: number };

export function plan(pool: PickItem[], budget: number, count: number) {
  const results: Bundle[] = [];
  if (!Number.isSafeInteger(budget) || ![1, 2, 3].includes(count)) return results;
  // Bound the search while keeping the cheapest feasible combination.
  const affordable = pool.filter((item) => item.cost <= budget);
  const candidates = [
    ...new Set([
      ...affordable.slice(0, 40),
      ...affordable.sort((a, b) => a.cost - b.cost).slice(0, 3),
    ]),
  ];
  function search(start: number, items: PickItem[], total: number, score: number) {
    if (items.length === count) {
      results.push({ items, total, score });
      return;
    }
    for (let i = start; i < candidates.length; i++) {
      const item = candidates[i];
      if (total + item.cost <= budget)
        search(i + 1, [...items, item], total + item.cost, score + item.score);
    }
  }
  search(0, [], 0, 0);
  return results.sort((a, b) => b.score - a.score || a.total - b.total).slice(0, 10);
}

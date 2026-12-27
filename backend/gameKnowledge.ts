import type { Game } from '../types/backend';

type Guide = {
  difficulty: '可調' | '高' | '視任務而定';
  controls: string;
  session: string;
  mode: string;
  audience: string;
};

// Editorial guidance. Session length is a suggested time slot, not completion time.
const guides = new Map<string, Guide>([
  ['Cyberpunk 2077', { difficulty: '可調', controls: '需熟悉第一人稱瞄準與技能搭配', session: '30 至 60 分鐘', mode: '單人', audience: '科幻劇情與自由探索' }],
  ['Elden Ring', { difficulty: '高', controls: '需要練習閃避與攻擊時機', session: '45 至 90 分鐘', mode: '單人、線上多人召喚協作', audience: '開放世界探索與高難度戰鬥' }],
  ['Hogwarts Legacy', { difficulty: '可調', controls: '可從故事難度開始練習咒語組合', session: '30 至 60 分鐘', mode: '單人', audience: '魔法冒險與校園探索' }],
  ['The Witcher 3', { difficulty: '可調', controls: '可先選較低難度，逐步熟悉劍術與法印', session: '30 至 60 分鐘', mode: '單人', audience: '奇幻劇情與分支任務' }],
  ['GTA V', { difficulty: '視任務而定', controls: '要在駕駛與射擊間切換', session: '30 至 60 分鐘', mode: '單人劇情，線上多人需確認 GTA Online 版本', audience: '城市探索與駕駛' }],
  ['Dark Souls III', { difficulty: '高', controls: '需要管理耐力並抓準翻滾時機', session: '30 至 60 分鐘', mode: '單人、線上多人召喚協作', audience: '反覆挑戰首領與近戰操作' }],
  ['The Last of Us Remastered', { difficulty: '可調', controls: '需要潛行並分配有限物資', session: '30 至 60 分鐘', mode: '單人劇情、獨立多人對戰模式', audience: '生存恐怖與劇情' }],
]);

export function guideText(game: Game) {
  const guide = guides.get(game.name);
  if (!guide) return '';
  return `難度${guide.difficulty}，${guide.controls}。適合喜歡${guide.audience}的玩家。建議每次預留 ${guide.session}。遊玩模式：${guide.mode}。`;
}

export function beginnerScore(game: Game) {
  const guide = guides.get(game.name);
  return !guide || guide.difficulty === '視任務而定' ? 0 : guide.difficulty === '高' ? -35 : 20;
}

export function beginnerAdvice(game: Game) {
  const guide = guides.get(game.name);
  if (!guide) return '目前缺少難度資料，還無法判斷是否適合新手。';
  if (guide.difficulty === '視任務而定') return '難度視任務而定，' + guide.controls + '。';
  return (guide.difficulty === '高' ? '新手上手較有挑戰，' : '新手可先調低難度，') + guide.controls + '。';
}

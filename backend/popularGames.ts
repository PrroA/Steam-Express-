import type { Game } from '../types/backend';

// Steam app IDs identify artwork only. Prices and inventory are demo values.
const titles: [number, string, number, string][] = [
  [413150, 'Stardew Valley', 14.99, '星露谷物語。下班後放鬆種田、釣魚與經營農場，支援多人合作，休閒新手也能自由探索。'],
  [1158310, 'Crusader Kings III', 49.99, '十字軍之王 3。中世紀王朝經營，透過外交、婚姻與戰爭擴張領地，可暫停思考的策略模擬。'],
  [646570, 'Slay the Spire', 24.99, '殺戮尖塔。單人卡牌構築與回合制策略，沒有即時操作壓力，可以慢慢思考每一步。'],
  [2379780, 'Balatro', 14.99, '小丑牌。用撲克牌組合連鎖加分，適合下班短局放鬆，不需要快速反應的策略卡牌。'],
  [105600, 'Terraria', 9.99, '泰拉瑞亞。像素沙盒生存冒險，和朋友多人合作挖礦、建造基地與挑戰頭目。'],
  [1145360, 'Hades', 24.99, '黑帝斯。希臘神話地城動作冒險，節奏快、反覆挑戰與武器搭配，穿插角色劇情。'],
  [367520, 'Hollow Knight', 14.99, '窟窿騎士。探索地下王國的單人橫向動作冒險，重視精準跳躍與高難度戰鬥。'],
  [2358720, 'Black Myth: Wukong', 59.99, '黑神話悟空。西遊題材的單人動作 RPG，運用法術與棍法挑戰強敵。'],
  [1086940, "Baldur's Gate 3", 59.99, '柏德之門 3。奇幻 RPG，回合制戰術與分支劇情，能和朋友多人合作進行冒險。'],
  [1174180, 'Red Dead Redemption 2', 59.99, '碧血狂殺 2。西部開放世界，騎馬探索荒野、狩獵與沉浸式單人劇情。'],
  [814380, 'Sekiro: Shadows Die Twice', 59.99, '隻狼。日本戰國忍者動作遊戲，強調招架時機、高難度頭目與潛行。'],
  [570940, 'Dark Souls Remastered', 39.99, '黑暗靈魂重製版。黑暗奇幻動作 RPG，探索交錯地圖與挑戰高難度頭目。'],
  [1593500, 'God of War', 49.99, '戰神。北歐神話中的父子旅程，融合單人劇情、近戰動作和環境解謎。'],
  [582010, 'Monster Hunter: World', 29.99, '魔物獵人世界。多人合作狩獵大型魔物，採集素材打造裝備，動作戰鬥與長期養成。'],
  [553850, 'HELLDIVERS 2', 39.99, '絕地戰兵 2。四人線上合作射擊，與隊友呼叫支援，在科幻戰場完成任務。'],
  [892970, 'Valheim', 19.99, '英靈神殿。維京開放世界生存，線上多人合作建造村落、航海探索與討伐頭目。'],
  [1623730, 'Palworld', 29.99, '幻獸帕魯。開放世界生存與夥伴收集，支援多人合作建造基地和自動化生產。'],
  [945360, 'Among Us', 4.99, '太空狼人殺。適合朋友聚會的多人派對推理，透過討論找出冒名者。'],
  [1426210, 'It Takes Two', 39.99, '雙人成行。專為兩人合作設計的劇情冒險，適合情侶或朋友一起解謎與跳躍。'],
  [728880, 'Overcooked! 2', 24.99, '煮過頭 2。多人合作料理派對，朋友分工備料與上菜，限時關卡考驗默契。'],
  [620, 'Portal 2', 9.99, '傳送門 2。科幻空間解謎，單人故事與雙人合作關卡，利用傳送門破解機關。'],
  [264710, 'Subnautica', 29.99, '深海迷航。單人海底生存探索，建造潛艇與基地，在未知深海感受緊張氣氛。'],
  [1196590, 'Resident Evil Village', 39.99, '惡靈古堡 8 村莊。第一人稱恐怖生存，搜集有限資源、解謎與射擊。'],
  [1551360, 'Forza Horizon 5', 59.99, '極限競速地平線 5。墨西哥開放世界賽車，收集跑車、自由兜風或與朋友競速。'],
  [427520, 'Factorio', 35, '異星工廠。規劃輸送帶和工廠生產線，以自動化解決物流瓶頸，支援多人合作。'],
];

export function missingGames(existing: Pick<Game, 'id' | 'name'>[]): Game[] {
  let id = existing.reduce((max, game) => Math.max(max, game.id), 0);
  const names = new Set(existing.map(game => game.name.trim().toLowerCase()));
  return titles.filter(([, name]) => !names.has(name.toLowerCase())).map(([app, name, amount, description]) => {
    const price = '$' + amount.toFixed(2);
    return {
      id: ++id, name, description, price, isActive: true,
      image: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + app + '/header.jpg',
      variants: [{ id: 'standard', name: '標準版', price, stock: 20 }],
    };
  });
}

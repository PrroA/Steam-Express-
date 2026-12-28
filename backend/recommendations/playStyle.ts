// Query paraphrases must be backed by features in the catalog, never a fixed game ID.
const styles = [
  { query: /下班|放鬆|放空|工作很累|不(?:用|想|太需要)動.{0,3}腦|無腦|紓壓/,
    mood: true, evidence: /放鬆|休閒|種田/, reason: '節奏休閒，適合放鬆' },
  { query: /手殘|不需要一直操作|不用拼手速|慢慢想|反應慢|不用快速反應/,
    evidence: /回合制|沒有即時操作壓力|不需要快速反應|可暫停思考/, reason: '可以慢慢思考，不必拚手速' },
  { query: /另一半|男友|女友|伴侶|情侶|兩個人|雙人|兩人/,
    evidence: /兩人合作|雙人合作|情侶/, reason: '適合兩人一起合作' },
  { query: /動腦過關|解謎|解機關|一起破關|破解謎題/,
    evidence: /解謎|破解機關/, reason: '有解謎關卡可以挑戰' },
  { query: /生產線|產線|輸送帶|機器自己跑|原料.{0,6}成品|自動化/,
    specific: /工廠|生產線|輸送帶/, evidence: /生產線|工廠|自動化生產/, reason: '可以規劃自動化生產' },
  { query: /開車|兜風|飆車|賽車|跑車/,
    evidence: /賽車|兜風|跑車/, reason: '能開車兜風或競速' },
  { query: /煮飯|料理|廚房|下廚|烹飪|做菜/,
    evidence: /料理|廚房|烹飪/, reason: '有料理玩法' },
  { query: /短局|短短一局|午休|碎片時間|時間不多/,
    evidence: /短局|短時間/, reason: '適合空檔玩一局' },
];

export function playStyles(message: string) {
  const matches = styles.filter(style => {
    const match = style.query.exec(message);
    return match && !/(不要|不想|避免|排除)(玩|再玩|找)?$/.test(message.slice(0, match.index));
  });
  return matches.some(style => !style.mood) ? matches.filter(style => !style.mood) : matches;
}

export function isPlayStyleSearch(message: string) {
  return /想玩|想找|遊戲|連線|打個|破關|過關|手殘|下班.*放鬆|放空.*開車|喜歡.*機器/.test(message)
    && playStyles(message).length > 0;
}

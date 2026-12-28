export const likedReason = '你曾對這款遊戲表示感興趣';

export const feedbackLabels = {
  like: '感興趣',
  less: '不感興趣',
  hide: '不要再推薦',
};

export type Choice = keyof typeof feedbackLabels;
export type Feedback = Partial<Record<number, Choice>>;

export function feedbackScore(choice?: Choice) {
  return choice === 'like' ? 35 : choice === 'less' ? -65 : 0;
}

export function feedbackByGame(rows: { gameId: number; choice: Choice }[]): Feedback {
  return Object.fromEntries(rows.map(row => [row.gameId, row.choice]));
}

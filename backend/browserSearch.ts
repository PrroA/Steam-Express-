import index from './browserIndex.json';
import type { Game } from '../types/backend';
import { documentFor } from './hybridSearch';

const documents = new Map(index.rows.map(row => [row.content, row.vector]));

export function browserScores(games: Game[], input: unknown) {
  if (!Array.isArray(input) || input.length !== 384 || !input.every(Number.isFinite)) return;
  const norm = Math.hypot(...input);
  if (Math.abs(norm - 1) > 0.01) return;
  const scores = new Map<number, number>();
  for (const game of games) {
    if (game.isActive === false) continue;
    const vector = documents.get(documentFor(game));
    if (!vector) continue;
    const similarity = vector.reduce((sum, x, i) => sum + x * input[i], 0) / (100000 * norm);
    // E5 cosine scores cluster near 0.8. Map the useful range to ranking points.
    scores.set(game.id, Math.max(0, Math.min(65, (similarity - 0.80) * 500)));
  }
  return scores.size >= 2 ? scores : undefined;
}

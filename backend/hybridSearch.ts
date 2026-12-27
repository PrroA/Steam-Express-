import type { PrismaClient } from '@prisma/client';
import type { Game } from '../types/backend';
import { guideText } from './gameKnowledge';

export const model = 'bge-m3';
export const documentFor = (game: Game) => [game.name, game.description, guideText(game)].join('\n');

export async function embed(inputs: string[], timeout = 4000): Promise<number[][]> {
  const base = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const response = await fetch(base + '/api/embed', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: inputs }), signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error('Embedding service unavailable');
  const { embeddings } = await response.json();
  if (!Array.isArray(embeddings) || embeddings.length !== inputs.length ||
      !embeddings.every(v => Array.isArray(v) && v.length === 1024 && v.every(Number.isFinite) && v.some(Boolean))) {
    throw new Error('Invalid embedding response');
  }
  return embeddings;
}

export async function semanticScores(db: PrismaClient, games: Game[], query: string) {
  const [vector] = await embed([query.slice(0, 500)]);
  const rows = await db.$queryRaw<{ game_id: number; content: string; similarity: number }[]>`
    SELECT game_id, content, 1 - (embedding <=> ${JSON.stringify(vector)}::vector) AS similarity
    FROM game_embeddings WHERE model = ${model} ORDER BY similarity DESC LIMIT 30`;
  const docs = new Map(games.map(game => [game.id, documentFor(game)]));
  const scores = new Map<number, number>();
  for (const row of rows) {
    if (docs.get(row.game_id) !== row.content || !Number.isFinite(row.similarity)) continue;
    scores.set(row.game_id, Math.max(0, Math.min(1, row.similarity) - 0.35) * 100);
  }
  return scores;
}

// Keep a lexical signal for Chinese phrases even when the model is offline.
export function hybridBonus(game: Game, query: string, scores?: Map<number, number>) {
  const content = documentFor(game).toLowerCase();
  const meaningful = query.replace(/可以|想找|遊戲|適合|有沒有|推薦|一起|幫我/g, ' ');
  const pairs = new Set(Array.from(meaningful.matchAll(/(?=([一-鿿]{2}))/gu), match => match[1]));
  let lexical = 0;
  for (const pair of pairs) if (content.includes(pair)) lexical += 8;
  if (/料理|廚房|下廚|烹飪|做菜/.test(query) && /料理|廚房|烹飪/.test(content)) lexical += 16;
  if (/下班|放鬆|不需要一直操作|不用拼手速/.test(query) && /放鬆|休閒|沒有即時操作壓力/.test(content)) lexical += 16;
  return Math.min(40, lexical) + (scores?.get(game.id) ?? 0);
}

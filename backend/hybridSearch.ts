import { playStyles } from './recommendations/playStyle';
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

let cache: { key: string; vectors: Promise<number[][]> } | undefined;

function catalogVectors(docs: string[]) {
  const key = JSON.stringify([process.env.OLLAMA_BASE_URL, model, docs]);
  if (cache?.key !== key) {
    const vectors = embed(docs, 15000);
    cache = { key, vectors };
    vectors.catch(() => { if (cache?.vectors === vectors) cache = undefined; });
  }
  return cache.vectors;
}

function cosine(a: number[], b: number[]) {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return dot / Math.sqrt(aa * bb);
}

function relevance(similarity: number) {
  return Math.max(0, Math.min(1, similarity) - 0.35) * 100;
}

export async function semanticScores(db: PrismaClient | undefined, games: Game[], query: string) {
  const hints = playStyles(query).map(style => style.reason);
  const enriched = [query.slice(0, 500), ...hints].join('\n');
  const active = games.filter(game => game.isActive !== false);
  if (!active.length) return new Map<number, number>();
  const [vector] = await embed([enriched]);
  if (!db) {
    // SQLite demo only: keep a bounded in-memory index, without storing user queries.
    if (active.length > 100) return new Map<number, number>();
    const vectors = await catalogVectors(active.map(documentFor));
    return new Map(active.map((game, i) => [game.id, relevance(cosine(vector, vectors[i]))]));
  }
  const rows = await db.$queryRaw<{ game_id: number; content: string; similarity: number }[]>`
    SELECT game_id, content, 1 - (embedding <=> ${JSON.stringify(vector)}::vector) AS similarity
    FROM game_embeddings WHERE model = ${model} ORDER BY similarity DESC LIMIT 30`;
  const docs = new Map(active.map(game => [game.id, documentFor(game)]));
  const scores = new Map<number, number>();
  for (const row of rows) {
    if (docs.get(row.game_id) !== row.content || !Number.isFinite(row.similarity)) continue;
    scores.set(row.game_id, relevance(row.similarity));
  }
  return scores;
}

// Keep a lexical signal for Chinese phrases even when the model is offline.
export function hybridMatch(game: Game, query: string, scores?: Map<number, number>) {
  const content = documentFor(game).toLowerCase();
  const meaningful = query.replace(/可以|想找|遊戲|適合|有沒有|推薦|一起|幫我/g, ' ');
  const pairs = new Set(Array.from(meaningful.matchAll(/(?=([一-鿿]{2}))/gu), match => match[1]));
  let lexical = 0;
  for (const pair of pairs) if (content.includes(pair)) lexical += 8;
  const matches = playStyles(query).filter(style => style.evidence.test(content));
  const reasons = matches.map(style => style.reason);
  const specificity = matches.some(style => style.specific?.test(content)) ? 12 : 0;
  const relevance = Math.min(40, lexical) + Math.min(60, reasons.length * 30) + specificity;
  return { bonus: relevance + (scores?.get(game.id) ?? 0), reasons };
}

export function matchesPlayStyle(game: Game, query: string, scores?: Map<number, number>) {
  const styles = playStyles(query);
  if (!styles.length || (scores?.get(game.id) ?? 0) >= 30) return true;
  const content = documentFor(game);
  return styles.some(style => style.evidence.test(content));
}

export function hybridBonus(game: Game, query: string, scores?: Map<number, number>) {
  return hybridMatch(game, query, scores).bonus;
}

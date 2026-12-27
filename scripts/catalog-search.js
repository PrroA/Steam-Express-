const { PrismaClient } = require('@prisma/client');
const { createPrismaGameRepository } = require('../backend-build/prismaGameRepository');
const { missingGames } = require('../backend-build/popularGames');
const { model, embed, documentFor, semanticScores } = require('../backend-build/hybridSearch');

async function run(db) {
  const catalog = createPrismaGameRepository(db);
  const action = process.argv[2];
  if (action === 'seed') {
    const count = await db.$transaction(async tx => {
      await tx.$executeRawUnsafe('LOCK TABLE games IN SHARE ROW EXCLUSIVE MODE');
      const games = missingGames(await tx.game.findMany({ select: { id: true, name: true } }));
      const repo = createPrismaGameRepository(tx);
      for (const game of games) await repo.create(game);
      return games.length;
    });
    process.stdout.write('Added games: ' + count + '\n');
    return;
  }
  const games = await catalog.list();
  if (!games.length) throw new Error('No active games');
  if (action === 'evaluate') {
    const { buildProductSearch } = require('../backend-build/routes/chatRoutes');
    const cases = [
      ['想找下班後放鬆，不需要一直操作的遊戲', ['Balatro', 'Stardew Valley', 'Slay the Spire']],
      ['想找和另一半一起動腦過關的遊戲', ['It Takes Two', 'Portal 2']],
      ['想找能安排產線和輸送帶的遊戲', ['Factorio']],
      ['想找可以飆車兜風的遊戲', ['Forza Horizon 5']],
      ['想找可以和朋友下廚的遊戲', ['Overcooked! 2']],
    ];
    for (const hybrid of [false, true]) {
      if (hybrid && process.env.HYBRID_SEARCH !== 'true') continue;
      let hits = 0;
      for (const [query, expected] of cases) {
        const scores = hybrid ? await semanticScores(db, games, query) : undefined;
        if (hybrid && !scores.size) throw new Error('Rebuild the embedding index first');
        const result = buildProductSearch({ games }, query, null, undefined, scores);
        const names = result.sources.map(source => source.title);
        if (names.some(name => expected.includes(name))) hits++;
        process.stdout.write(query + ': ' + names.join(', ') + '\n');
      }
      process.stdout.write((hybrid ? 'Hybrid' : 'Lexical') + ' Hit@2: ' + hits + '/' + cases.length + '\n');
    }
    return;
  }
  if (action !== 'index') throw new Error('Expected seed, index or evaluate');
  await db.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS vector');
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS game_embeddings (
    game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
    model TEXT NOT NULL, content TEXT NOT NULL, embedding vector(1024) NOT NULL)`);
  const indexed = await db.$queryRaw`SELECT game_id, content FROM game_embeddings WHERE model = ${model}`;
  const existing = new Map(indexed.map(row => [row.game_id, row.content]));
  const pending = games.filter(game => existing.get(game.id) !== documentFor(game));
  for (let start = 0; start < pending.length; start += 8) {
    const batch = pending.slice(start, start + 8);
    const docs = batch.map(documentFor);
    const vectors = await embed(docs, 120000);
    await db.$transaction(batch.map((game, i) => db.$executeRaw`
      INSERT INTO game_embeddings (game_id, model, content, embedding)
      VALUES (${game.id}, ${model}, ${docs[i]}, ${JSON.stringify(vectors[i])}::vector)
      ON CONFLICT (game_id) DO UPDATE SET model = excluded.model, content = excluded.content,
        embedding = excluded.embedding`));
  }
  process.stdout.write('Indexed games: ' + pending.length + '\n');
}

const db = new PrismaClient();
run(db).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.$disconnect());

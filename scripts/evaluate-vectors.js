// Optional lab dependencies are isolated from the production install.
const { createRequire } = require('node:module');
const lab = createRequire(require('node:path').resolve(__dirname, '../.cache/vector-check/package.json'));
const { PGlite } = lab('@electric-sql/pglite');
const { vector } = lab('@electric-sql/pglite-pgvector');
const { classifyChatIntent } = require('../backend-build/chatIntent');
const { games: originals } = require('../backend-build/state');
const { missingGames } = require('../backend-build/popularGames');
const { documentFor, embed, model, semanticScores } = require('../backend-build/hybridSearch');
const { buildProductSearch } = require('../backend-build/recommendations/products');
const cases = require('./search-holdout.json');

async function run() {
  const games = [...originals, ...missingGames(originals)];
  const pg = new PGlite({ extensions: { vector } });
  try {
    await pg.exec(`CREATE EXTENSION vector;
      CREATE TABLE game_embeddings (
        game_id INTEGER PRIMARY KEY, model TEXT, content TEXT, embedding vector(1024)
      );`);
    const docs = games.map(documentFor);
    for (let i = 0; i < games.length; i += 4) {
      const batch = await embed(docs.slice(i, i + 4), 120000);
      for (const [j, embedding] of batch.entries()) {
        await pg.query('INSERT INTO game_embeddings VALUES ($1, $2, $3, $4::vector)',
          [games[i+j].id, model, docs[i+j], JSON.stringify(embedding)]);
      }
    }
    // Bind the same parameterized template used by the Prisma search path.
    const db = {
      async $queryRaw(parts, ...values) {
        const sql = parts.reduce((text, part, i) => text + '$' + i + part);
        return (await pg.query(sql, values)).rows;
      },
    };
    const search = (query, scores) => buildProductSearch({ games }, query, null, undefined, scores)
      .sources.map(source => source.title);
    const totals = {};
    let routed = 0;
    for (const [query, expected] of cases) {
      const [embedding] = await embed([query], 30000);
      const nearest = await pg.query(
        'SELECT game_id FROM game_embeddings ORDER BY embedding <=> $1::vector, game_id LIMIT 2',
        [JSON.stringify(embedding)]
      );
      const scores = await semanticScores(db, games, query);
      if (!scores.size) throw new Error('Missing semantic scores');
      const results = {
        offline: search(query),
        vector: nearest.rows.map(row => games.find(game => game.id === row.game_id).name),
        hybrid: search(query, scores),
      };
      const intent = classifyChatIntent(query, () => false);
      if (['search', 'decision', 'recommendation'].includes(intent)) routed++;
      process.stdout.write([intent, query, JSON.stringify(results)].join(' ') + '\n');
      for (const [mode, names] of Object.entries(results)) {
        const count = totals[mode] ??= [0, 0];
        if (expected.includes(names[0])) count[0]++;
        if (names.some(name => expected.includes(name))) count[1]++;
      }
    }
    process.stdout.write(`Direct search intents (classifier only): ${routed}/${cases.length}\n`);
    process.stdout.write(`${model} ${games.length} games; ${cases.length} queries; [Hit@1, Hit@2] ${JSON.stringify(totals)}\n`);
  } finally {
    await pg.close();
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });

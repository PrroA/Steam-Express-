const fs = require('node:fs');
const { env, pipeline } = require('@huggingface/transformers');
const { games } = require('../backend-build/state');
const { missingGames } = require('../backend-build/popularGames');
const { documentFor } = require('../backend-build/hybridSearch');

async function build() {
  const model = 'Xenova/multilingual-e5-small';
  const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
  env.localModelPath = '.cache/e5/';
  env.cacheDir = '.cache/e5-downloads';
  const encoder = await pipeline('feature-extraction', model, { revision, dtype: 'q8' });
  const rows = [];
  for (const game of [...games, ...missingGames(games)]) {
    const content = documentFor(game);
    const result = await encoder('passage: ' + content, { pooling: 'mean', normalize: true });
    rows.push({ content, vector: Array.from(result.data, value => Math.round(value * 100000)) });
  }
  fs.writeFileSync('backend/browserIndex.json', JSON.stringify({ model, revision, rows }) + '\n');
  process.stdout.write('Indexed ' + rows.length + ' games\n');
}

build().catch(error => { console.error(error.message); process.exitCode = 1; });

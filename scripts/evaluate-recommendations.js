const assert = require('node:assert/strict');
Object.assign(process.env, {
  NODE_ENV: 'test', STORE_DB: 'sqlite', SQLITE_DB_PATH: ':memory:', SEED_POPULAR_GAMES: 'true',
  OPENAI_API_KEY: '', CATALOG_TOOL_PROVIDER: 'off', HYBRID_SEARCH: 'false', OLLAMA_BASE_URL: 'http://127.0.0.1:1',
});

// Independent labels: do not derive expected answers from the production filters.
const openWorld = ['Valheim', 'Palworld'];
const horror = ['Resident Evil Village', 'The Last of Us Remastered'];
const generic = '推薦一款遊戲';
const scenarios = [
  { message: '推薦開放世界遊戲，預算 30 美元', budget: 30, allowed: openWorld },
  { message: '推薦生存遊戲，預算 $10', budget: 10, allowed: ['Terraria'] },
  { message: '推薦劇情遊戲，預算 $10', budget: 10, allowed: ['Portal 2'] },
  { message: '推薦恐怖遊戲', allowed: horror },
  { message: '推薦生存遊戲，不要恐怖', exclude: horror, allowed: ['Terraria', ...openWorld, 'Subnautica'] },
  { message: '推薦遊戲，預算 $4.99', budget: 4.99, allowed: ['Among Us'] },
  { message: '推薦遊戲，預算 $1', budget: 1, empty: true },
  { message: generic, memory: '開放世界、不要恐怖', budget: 30, exclude: horror, allowed: openWorld },
  { message: generic, memory: '劇情', budget: 10, allowed: ['Portal 2'] },
  { message: generic, memory: '恐怖', budget: 50, allowed: horror },
  { message: generic, memory: '生存、不要恐怖', budget: 10, exclude: horror, allowed: ['Terraria'] },
  { message: '推薦恐怖遊戲', memory: '開放世界、不要恐怖', budget: 50, allowed: horror },
];

const server = require('../server').listen(0, '127.0.0.1', async () => {
  let token;
  async function request(path, method, body) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    });
    assert.ok(response.ok, path + ': ' + response.status);
    if (response.status !== 204) return response.json();
  }
  try {
    const account = { username: 'quality_eval', password: 'Evaluation1!' };
    await request('/register', 'POST', account);
    token = (await request('/login', 'POST', account)).token;
    assert.ok(token);
    const games = await request('/games', 'GET');
    const catalog = new Map(games.map(game => [game.id, game]));
    const results = {};
    const failures = [];
    function measure(metric, ok) {
      const counts = results[metric] ??= [0, 0];
      counts[0] += Number(ok);
      counts[1]++;
      return ok;
    }
    async function ask(message) {
      const answer = await request('/chat/rag', 'POST', { message });
      assert.match(answer.mode, /recommendation|decision|product-search/, message);
      assert.equal(answer.grounded, answer.sources.length > 0);
      const picks = answer.sources.slice(0, 2);
      assert.equal(new Set(picks.map(p => p.gameId)).size, picks.length);
      for (const pick of picks) {
        const game = catalog.get(pick.gameId);
        assert.ok(game && game.name === pick.title, message + ': unknown game');
        assert.equal(pick.price, game.price, game.name);
      }
      return picks;
    }
    for (const item of scenarios) {
      const { message, memory, budget, allowed, exclude, empty } = item;
      const matches = picks => picks.length > 0 && picks.every(p => allowed.includes(p.title));
      const paired = memory && message === generic;
      if (paired) {
        const baseline = await ask(message);
        assert.ok(baseline.length, 'Empty baseline: ' + message);
        measure('Without memory', matches(baseline));
      }
      if (memory) {
        await request('/assistant-memory', 'PUT', { preference: memory, budget });
      }
      const picks = await ask(message);
      const checks = [empty ? measure('No match', !picks.length) : measure('Relevant top results', matches(picks))];
      if (memory) {
        checks.push(measure(paired ? 'With memory' : 'Explicit override', matches(picks)));
        await request('/assistant-memory', 'DELETE');
      }
      if (budget && !empty) checks.push(measure('Budget', picks.length > 0 && picks.every(p => Number(p.price.slice(1)) <= budget)));
      if (exclude) checks.push(measure('Exclusions', picks.length > 0 && picks.every(p => !exclude.includes(p.title))));
      if (!checks.every(Boolean)) failures.push({ item, picks: picks.map(p => p.title) });
    }
    for (const [metric, [passed, total]] of Object.entries(results)) {
      process.stdout.write(metric + ': ' + passed + '/' + total + ' (' + Math.round(100 * passed / total) + '%)\n');
    }
    assert.ok(results['With memory'][0] > results['Without memory'][0], 'No improvement from memory');
    assert.deepEqual(failures, [], JSON.stringify(failures, null, 2));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

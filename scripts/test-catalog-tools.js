const assert = require('node:assert/strict');
Object.assign(process.env, {
  NODE_ENV: 'test', STORE_DB: 'sqlite', SQLITE_DB_PATH: ':memory:',
  OPENAI_API_KEY: '', CATALOG_TOOL_PROVIDER: 'ollama', HYBRID_SEARCH: 'false',
});
const cases = [
  ['想找 25 美元以下的遊戲', 'search_games'],
  ['Elden Ring 有哪些版本？', 'show_editions'],
  ['比較 Elden Ring 和 The Witcher 3', 'compare_games'],
  ['根據我的遊戲庫推薦下一款遊戲', 'recommend_games'],
  ['推薦一款適合我的遊戲', 'recommend_games'],
  ['想找能和朋友一起玩的遊戲', 'search_games'],
  ['我的訂單狀態', undefined, 'order-auth-required'],
  ['如何退款', undefined, 'service-rag-fallback'],
];

const server = require('../server').listen(0, '127.0.0.1', async () => {
  try {
    for (const [message, tool, mode] of cases) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/chat/rag', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }), signal: AbortSignal.timeout(15000),
      });
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.tool, tool, message);
      if (mode) assert.equal(result.mode, mode);
      if (tool) {
        assert.equal(result.provider, 'ollama');
        assert.ok(result.sources.length);
      }
      if (tool === 'show_editions') assert.match(result.reply, /Standard.*49\.99.*Deluxe/);
      if (tool === 'compare_games') assert.equal(result.comparison.length, 2);
      if (message.includes('25')) assert.ok(result.sources.every(s => Number(s.price.slice(1)) <= 25));
      process.stdout.write(message + ': ' + (tool || mode) + '\n');
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

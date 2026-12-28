// Keep evaluation isolated from the developer's store and paid chat provider.
Object.assign(process.env, {
  NODE_ENV: 'test', STORE_DB: 'sqlite', SQLITE_DB_PATH: ':memory:',
  HYBRID_SEARCH: 'true', SEED_POPULAR_GAMES: 'true', OPENAI_API_KEY: '',
  OLLAMA_MODEL: 'no-chat-model',
});
const cases = require('./search-holdout.json');
const controls = ["明天天氣如何","我要取消訂單","我喜歡吃火鍋","如何申請退款","想去海邊度假","幫我寫一首詩","我想學騎馬","介紹一下北歐神話","如何寫程式","帳號登不進去","你好","我想買台電腦"];

const server = require('../server').listen(0, '127.0.0.1', async () => {
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/chat/rag';
    let routed = 0, hits = 0, falsePositives = 0;
    for (const [message, expected] of [...cases, ...controls.map(q => [q, null])]) {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }), signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error('Chat HTTP ' + response.status);
      const { mode, sources } = await response.json();
      const search = mode === 'product-search';
      if (expected) {
        if (search) routed++;
        if (search && expected.includes(sources[0]?.title)) hits++;
      } else if (search || sources.some(source => source.type === 'catalog')) falsePositives++;
      process.stdout.write([message, mode, sources[0]?.title].join(' | ') + '\n');
    }
    process.stdout.write(`Search ${routed}/${cases.length}, Hit@1 ${hits}/${cases.length}, false positives ${falsePositives}/${controls.length}\n`);
    if (hits !== cases.length || falsePositives) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

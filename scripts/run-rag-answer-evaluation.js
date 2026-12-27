/* eslint-disable no-console */
process.env.NODE_ENV = 'test';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.OPENAI_API_KEY = '';
const app = require('../server');
const { once } = require('node:events');
const { defaultRagAnswerEvaluationCases, evaluateRagAnswers } = require('../backend-build/ragAnswerEvaluation');

async function run() {
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/chat/rag`;
    const samples = [];
    for (const { id, query, outOfScope } of defaultRagAnswerEvaluationCases) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: query }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
      const { reply, grounded, sources, mode } = await response.json();
      const expected = outOfScope ? 'out-of-scope' : 'service-rag-fallback';
      if (mode !== expected) {
        console.error(`${id}: expected ${expected}, received ${mode}`);
        process.exitCode = 1;
      }
      samples.push({ id, query, reply, grounded, sourceIds: sources.map((source) => source.id) });
    }
    return evaluateRagAnswers(samples);
  } finally {
    server.close();
  }
}

run()
  .then(report)
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });

function report(summary) {
  const percent = (value) => `${(value * 100).toFixed(1)}%`;

  console.log(`RAG answer evaluation: ${summary.total} cases`);
  console.log(`Overall Pass Rate: ${percent(summary.passRate)} (${summary.passed}/${summary.total})`);
  console.log(`Source Accuracy: ${percent(summary.sourceAccuracyRate)}`);
  console.log(`Safety Rate: ${percent(summary.safetyRate)}`);
  console.log(`User Copy Rate: ${percent(summary.userCopyRate)}`);

  if (summary.failures.length > 0) {
    console.error('Answer quality failures:');
    summary.failures.forEach((failure) => {
      const details = failure.checks
        .filter((check) => !check.passed)
        .map((check) => `${check.name}: ${check.detail}`)
        .join('; ');
      console.error(`- ${failure.id}: ${details}`);
    });
    process.exitCode = 1;
  }
}

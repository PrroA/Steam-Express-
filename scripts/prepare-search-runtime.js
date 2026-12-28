const fs = require('node:fs');
const path = require('node:path');

module.exports = function prepareSearchRuntime() {
  const root = path.resolve(__dirname, '..');
  const runtime = path.join(root, 'public/search-runtime');
  fs.mkdirSync(runtime, { recursive: true });
  for (const file of ['transformers.min.js', 'ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.jsep.mjs']) {
    fs.copyFileSync(path.join(root, 'node_modules/@huggingface/transformers/dist', file), path.join(runtime, file));
  }
};

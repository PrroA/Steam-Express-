import { env, pipeline } from '/search-runtime/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = new URL('/search-runtime/', self.location.href).href;

let encoder;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      encoder = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
        revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', dtype: 'q8', device: 'wasm',
      });
      self.postMessage({ type: 'ready' });
      return;
    }
    const tensor = await encoder('query: ' + data.text.slice(0, 500), { pooling: 'mean', normalize: true });
    self.postMessage({ type: 'result', id: data.id, vector: Array.from(tensor.data) });
  } catch {
    self.postMessage({ type: 'failed' });
  }
};

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('../sveltekit/node_modules/typescript');

const source = fs.readFileSync('sveltekit/src/lib/aksa/semantic.worker.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const saved = new Map();
const embedded = [];
const loads = [];
const cache = {
  async match(key) { return saved.get(key)?.clone(); },
  async put(key, response) { saved.set(key, response.clone()); },
  async delete(key) { return saved.delete(key); }
};

function start(pages) {
  const messages = [];
  const listeners = [];
  const self = {
    postMessage(message) {
      messages.push(message);
      for (const listener of listeners.splice(0)) listener();
    }
  };
  const dependencies = {
    '@huggingface/transformers': {
      async pipeline() {
        return async text => {
          embedded.push(text);
          return { data: Float32Array.from({ length: 384 }, (_, i) => Number(i === text.length % 384)), dispose() {} };
        };
      }
    },
    './model-storage': { ModelStorageError: class extends Error {}, searchRevision: 'fixed-revision' },
    './onnx': { async loadModel(name, revision, bytes, factory, cachedOnly) { loads.push(cachedOnly); return factory(); } },
  };
  const context = { exports: {}, require: name => dependencies[name], self, console, Response, Float32Array, Map, Number, Promise,
    caches: { open: async () => cache }
  };
  vm.runInNewContext(compiled, context);
  async function request(data, predicate) {
    self.onmessage({ data: { ...data, pages } });
    while (!messages.some(predicate)) await new Promise(resolve => listeners.push(resolve));
    return messages.find(predicate);
  }
  return { request };
}

async function main() {
  const page = { title: 'One', href: '/one/', section: 'blog', passages: ['Intro', 'Deeper context'] };
  const first = start([page]);
  await first.request({ cache: 'model', cachedOnly: false }, message => message.ready);
  assert.deepEqual(embedded, ['One  Intro', 'One  Deeper context']);
  // Fixture vectors use length, so match only the second passage.
  const query = 'x'.repeat('One  Deeper context'.length);
  const result = await first.request({ id: 1, query }, message => message.id === 1);
  assert.equal(result.results[0].excerpt, 'Deeper context');
  assert.deepEqual(embedded.slice(2), [query]);
  const restart = start([page]);
  await restart.request({ cache: 'model', cachedOnly: true }, message => message.ready);
  assert.deepEqual(embedded.slice(3), ['One'], 'only warm up on a cache hit');
  const updated = start([{ ...page, passages: ['Intro', 'Updated content'] }]);
  await updated.request({ cache: 'model', cachedOnly: true }, message => message.ready);
  assert.deepEqual(loads, [false, true, true]);
  assert.deepEqual(embedded.slice(4), ['One  Updated content']);
  const stored = await (await cache.match('/.aksa/search-vectors-v1')).json();
  assert.deepEqual(stored.vectors.map(([text]) => text), ['One  Intro', 'One  Updated content']);
  const checkpoint = '/.aksa/passages-partial-v1';
  saved.set(checkpoint, Response.json({ revision: 'fixed-revision', vectors: [['One  Resumed', Array(384).fill(0)]] }));
  const resumed = start([{ ...page, passages: ['Resumed', 'New passage'] }]);
  await resumed.request({ cache: 'model', cachedOnly: true }, message => message.ready);
  assert.equal(embedded.includes('One  Resumed'), false);
  assert.equal(saved.has(checkpoint), false);
  console.log('Passages prepared before ready; query-only embedding, cached restart and incremental update passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

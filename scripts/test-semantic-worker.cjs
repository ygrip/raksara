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
  async put(key, response) { saved.set(key, response.clone()); }
};

function start(entries) {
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
    '$lib/metadata': { metadataUrl: file => `/metadata/${file}?v=build` },
    './search': { resultHref: (section, slug) => `/${section}/${slug}` }
  };
  const context = { exports: {}, require: name => dependencies[name], self, console, Response, Float32Array, Map, Number, Promise,
    caches: { open: async () => cache },
    fetch: async url => {
      assert.equal(url, '/metadata/search-index.json?v=build');
      return Response.json({ storedFields: entries });
    }
  };
  vm.runInNewContext(compiled, context);
  async function request(data, predicate) {
    self.onmessage({ data });
    while (!messages.some(predicate)) await new Promise(resolve => listeners.push(resolve));
    return messages.find(predicate);
  }
  return { request };
}

async function main() {
  const one = { title: 'One', slug: 'one', section: 'blog' };
  const two = { title: 'Two', slug: 'two', section: 'blog' };
  const first = start({ 0: one });
  await first.request({ cache: 'model', cachedOnly: false }, message => message.ready);
  assert.equal(embedded.filter(text => text === 'One ').length, 1);
  const second = start({ 0: one, 1: two });
  await second.request({ cache: 'model', cachedOnly: true }, message => message.ready);
  assert.deepEqual(loads, [false, true]);
  assert.equal(embedded.filter(text => text === 'One ').length, 1);
  assert.equal(embedded.filter(text => text === 'Two ').length, 1);
  const third = start({ 0: { ...one, title: 'Changed' } });
  await third.request({ cache: 'model', cachedOnly: true }, message => message.ready);
  assert.equal(embedded.filter(text => text === 'Changed ').length, 1);
  const updated = start({ 0: { ...one, title: 'Changed', body: 'New content' } });
  await updated.request({ cache: 'model', cachedOnly: true }, message => message.ready);
  const stored = await (await cache.match('/.aksa/search-vectors-v1')).json();
  assert.deepEqual(stored.vectors.map(([text]) => text), ['Changed  New content']);
  const passages = Array.from({ length: 9 }, (_, i) => `passage ${i}`);
  const result = await second.request({ id: 1, query: 'question', passages }, message => message.id === 1);
  assert.equal(result.scores.length, 8);
  assert.equal(embedded.filter(text => text.startsWith('passage')).length, 8);
  await second.request({ id: 2, query: 'question', passages }, message => message.id === 2);
  assert.equal(embedded.filter(text => text === 'question').length, 1);
  assert.equal(embedded.filter(text => text.startsWith('passage')).length, 8);
  console.log('Semantic worker cache and bounded passage retrieval passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

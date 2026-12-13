import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Run against Vite. Use real browser Cache Storage and Web Locks, tiny fixture
// files, and an isolated browser context. Never fetch model weights in CI.
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
try {
	const context = await browser.newContext();
	const base = process.env.POPUP_BASE_URL ?? 'http://127.0.0.1:5174';
	let downloads = 0;
	await context.route('**/*', route => {
		const url = new URL(route.request().url());
		if (url.origin !== base) return route.abort();
		if (url.pathname === '/fixture.wasm') {
			downloads++;
			return route.fulfill({ body: 'fixture' });
		}
		return route.continue();
	});
	const pages = await Promise.all([context.newPage(), context.newPage()]);
	await Promise.all(pages.map(page => page.goto(base, { waitUntil: 'domcontentloaded' })));
	const initialize = () => pages.map(page => page.evaluate(async () => {
		const storage = await import('/src/lib/aksa/model-storage.ts');
		return storage.withStorageLock(async () => {
			const files = await storage.modelFiles(storage.searchCache, 'rev', 165_000_000);
			await storage.runtimeBytes('/fixture.wasm');
			const url = `${location.origin}/resolve/rev/model.onnx`;
			if (!await files.cache.match(url)) {
				await files.cache.put(url, new Response('abc', { headers: { 'content-length': '3' } }));
			}
			await files.finish();
			return files.complete;
		});
	}));
	assert.deepEqual((await Promise.all(initialize())).sort(), [false, true]);
	assert.equal(downloads, 1);
	const [page] = pages;
	await page.reload({ waitUntil: 'domcontentloaded' });
	assert.deepEqual(await Promise.all(initialize()), [true, true]);
	assert.equal(downloads, 1);
	const result = await page.evaluate(async () => {
		const { modelFiles, searchCache, summaryCache, deleteModel } = await import('/src/lib/aksa/model-storage.ts');
		const estimate = navigator.storage.estimate.bind(navigator.storage);
		navigator.storage.estimate = async () => ({ quota: 350_000_000, usage: 300_000_000 });
		const reusable = (await modelFiles(searchCache, 'rev', 165_000_000)).complete;
		const cache = await caches.open(searchCache);
		await cache.delete('/resolve/rev/model.onnx');
		const attempts = await Promise.allSettled([
			modelFiles(searchCache, 'rev', 165_000_000), modelFiles(summaryCache, 'rev', 320_000_000)
		]);
		navigator.storage.estimate = estimate;
		await deleteModel(searchCache);
		const shared = await caches.has('raksara-aksa-runtime-v1');
		await deleteModel(summaryCache);
		return { reusable, shared, blocked: attempts.map(a => a.status), remaining: (await caches.keys()).filter(k => k.startsWith('raksara-aksa-')) };
	});
	assert.deepEqual(result, { reusable: true, shared: true, blocked: ['rejected', 'rejected'], remaining: [] });
	console.log('Concurrent installs, reload, low quota, partial cache and shared runtime deletion passed.');

	// Run the real pipeline discovery code, but stop at the weights. Early
	// metadata probes previously used /main/ and poisoned the cache status.
	const requests = [];
	await page.route('https://huggingface.co/**', route => {
		const url = route.request().url();
		requests.push(url);
		if (url.includes('/Qwen3-') && url.endsWith('/config.json')) {
			return route.fulfill({ json: {
				model_type: 'qwen3', hidden_size: 8, num_attention_heads: 2, num_hidden_layers: 1,
				'transformers.js_config': { use_external_data_format: { 'model_q4.onnx': 1 } }
			}, headers: { 'access-control-allow-origin': '*' } });
		}
		if (url.endsWith('config.json')) {
			return route.fulfill({ json: { model_type: 'bert', hidden_size: 8 }, headers: { 'access-control-allow-origin': '*' } });
		}
		return route.abort();
	});
	const weights = page.waitForRequest(request => request.url().endsWith('/model_quantized.onnx'));
	await page.evaluate(() => {
		const worker = new Worker('/src/lib/aksa/semantic.worker.ts', { type: 'module' });
		worker.postMessage({ cache: 'revision-fixture' });
	});
	await page.waitForFunction(async () => {
		const keys = await (await caches.open('revision-fixture')).keys();
		return keys.some(key => key.url.endsWith('/config.json'));
	});
	await weights;
	assert(requests.every(url => url.includes('/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/')));
	// Simulate discarding a tab just after the first durable Qwen checkpoint.
	await page.evaluate(async () => {
		const { answerCache, answerRevision, weightUrl, modelFiles } = await import('/src/lib/aksa/model-storage.ts');
		const files = await modelFiles(answerCache, answerRevision, 415_000_000);
		const size = 4 * 1024 * 1024;
		const fetch = window.fetch;
		window.fetch = async () => new Response(new Uint8Array(size + 13));
		try {
			const response = await files.cache.match(weightUrl);
			const reader = response.body.getReader();
			await reader.read();
			await reader.cancel();
		} finally { window.fetch = fetch; }
	});
	await page.reload();
	assert.equal(await page.evaluate(async () => {
		const storage = await import('/src/lib/aksa/model-storage.ts');
		return storage.answerCheckpoint();
	}), 1);
	const graph = page.waitForRequest(request => request.url().endsWith('/model_q4.onnx'), { timeout: 12000 });
	const external = page.waitForRequest(request => request.url().endsWith('/model_q4.onnx_data'), { timeout: 12000 });
	await page.evaluate(() => {
		const worker = new Worker('/src/lib/aksa/answer.worker.ts', { type: 'module' });
		worker.postMessage({ type: 'load', cachedOnly: false });
	});
	const [, transfer] = await Promise.all([graph, external]);
	assert.equal(transfer.headers().range, 'bytes=4194304-');
	const revision = await page.evaluate(async () => (await import('/src/lib/aksa/model-storage.ts')).answerRevision);
	assert(requests.filter(url => url.includes('/Qwen3-')).every(url => url.includes(`/resolve/${revision}/`)));
	console.log('MiniLM and Qwen3 probes, graphs and external weights use pinned revisions.');
} finally {
	await browser.close();
}

import { savedBytes, weightBytes, weightResponse } from './answer-download';

// Both workers and all tabs share the same origin quota. Hold this lock only
// while preparing the model, never during indexing or inference.
const lock = 'raksara-aksa-model-storage';
const reserve = 128_000_000;
const marker = '/.aksa/model-ready';
const runtime = 'raksara-aksa-runtime-v1';
export const searchRevision = '2c4055b12046f11709e9df2c122e59ffbdc2f900';
export const searchCache = 'raksara-aksa-meaning-v1';
export const answerCache = 'raksara-aksa-answers-v1';
export const answerRevision = '4799e655597b49210adb5c1ebe5b9d3bd04005a0';
export const weightUrl = `https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX-OPT/resolve/${answerRevision}/onnx/model_q4.onnx_data`;
export const summaryCache = 'raksara-aksa-summary-v1';

export class ModelStorageError extends Error {}

export async function withStorageLock<T>(task: () => Promise<T>): Promise<T> {
	if (!navigator.locks) throw new ModelStorageError('Safe model storage is unavailable in this browser.');
	return navigator.locks.request(lock, task);
}

export function deleteModel(name: string) {
	return withStorageLock(async () => {
		await caches.delete(name);
		if (!await caches.has(searchCache) && !await caches.has(summaryCache) && !await caches.has(answerCache)) await caches.delete(runtime);
	});
}

async function checkSpace(bytes: number) {
	const estimate = await navigator.storage?.estimate?.();
	if (!estimate?.quota || typeof estimate.usage !== 'number') {
		throw new ModelStorageError('Could not check available space. Download skipped.');
	}
	if (estimate.quota - estimate.usage < bytes + reserve) {
		throw new ModelStorageError('Not enough browser storage. Keeping 128 MB free.');
	}
}

export async function runtimeBytes(url: string) {
	const cache = await caches.open(runtime);
	const saved = await cache.match(url);
	if (saved) return saved.arrayBuffer();
	await checkSpace(35_000_000);
	const response = await fetch(url);
	if (!response.ok) throw new Error('Local runtime unavailable');
	const data = await response.arrayBuffer();
	if (data.byteLength > 35_000_000) throw new ModelStorageError('Unexpected runtime size.');
	for (const old of await cache.keys()) await cache.delete(old);
	await cache.put(url, new Response(data));
	return data;
}

function size(response?: Response) {
	const bytes = Number(response?.headers.get('content-length'));
	if (Number.isSafeInteger(bytes) && bytes > 0) return bytes;
	return 0;
}

export function searchInstalled() {
	return installed(searchCache, searchRevision, ['/model_quantized.onnx']);
}

export function answerInstalled() {
	return installed(answerCache, answerRevision, ['/model_q4.onnx', '/tokenizer.json']);
}

async function installed(name: string, revision: string, required: string[]) {
	if (!await caches.has(name)) return false;
	const cache = await caches.open(name);
	const markerFile = await cache.match(marker);
	if (!markerFile) return false;
	const expected: [string, number][] = await markerFile.json();
	if (name === answerCache && !weightsComplete(new Map(expected))) return false;
	if (!required.every(file => expected.some(([url]) => url.endsWith(file)))) return false;
	for (const [url, bytes] of expected) {
		if (!url.includes(`/resolve/${revision}/`) || size(await cache.match(url)) !== bytes) return false;
	}
	return true;
}

function weightsComplete(files: Map<string, number>) {
	return files.get(weightUrl) === weightBytes || savedBytes(weightUrl, files) === weightBytes;
}

export async function answerCheckpoint() {
	if (!await caches.has(answerCache)) return 0;
	const cache = await caches.open(answerCache);
	const files = new Map<string, number>();
	for (const key of await cache.keys()) {
		if (key.url.startsWith(weightUrl)) files.set(key.url, size(await cache.match(key)));
	}
	if (weightsComplete(files)) return 97;
	return Math.floor(savedBytes(weightUrl, files) / 4_125_000);
}

export async function modelFiles(name: string, revision: string, limit: number) {
	const cache = await caches.open(name);
	const manifest = await cache.match(marker);
	const files = new Map<string, number>();
	for (const key of await cache.keys()) {
		if (new URL(key.url).pathname === marker) continue;
		if (!key.url.includes(`/resolve/${revision}/`)) {
			await cache.delete(key);
			continue;
		}
		const bytes = size(await cache.match(key));
		if (bytes) files.set(key.url, bytes);
	}
	let complete = false;
	if (manifest) {
		const expected: [string, number][] = await manifest.json();
		complete = expected.length > 0 && expected.every(([url, bytes]) => files.get(url) === bytes);
	}
	if (name === answerCache && !weightsComplete(files)) complete = false;
	if (!complete) {
		// Old and interrupted caches can contain some usable files. Do not
		// discard those files or mistake the cache's existence for completion.
		const used = Array.from(files.values()).reduce((sum, bytes) => sum + bytes, 0);
		let extra = 0;
		if (!await caches.has(runtime)) extra = 35_000_000;
		await checkSpace(Math.max(0, limit - used) + extra);
	}
	let remaining = limit;
	for (const bytes of files.values()) remaining -= bytes;
	let failure: ModelStorageError | undefined;
	async function put(url: string, response: Response) {
		if (files.has(url)) return;
		const bytes = size(response);
		if (!url.includes(`/resolve/${revision}/`)) {
			failure = new ModelStorageError('Model revision mismatch. Download stopped.');
		} else if (!bytes) {
			failure = new ModelStorageError('Could not verify the downloaded file size.');
		} else if (bytes > remaining) {
			failure = new ModelStorageError('Model exceeds the storage limit. Download stopped.');
		}
		if (failure) throw failure;
		// Reserve synchronously: the encoder and decoder may finish together.
		remaining -= bytes;
		try {
			await checkSpace(bytes);
			await cache.put(url, response);
			files.set(url, bytes);
		} catch (error) {
			failure = new ModelStorageError('Browser could not save the model. Check free space.', { cause: error });
			throw failure;
		}
	}
	return {
		complete,
		cache: {
			async match(url: string) {
				const stored = await cache.match(url);
				if (stored || name !== answerCache || url !== weightUrl) return stored;
				// Serve one stream to Transformers without a second full-size copy.
				return weightResponse(url, savedBytes(url, files), cache, put);
			},
			put
		},
		async finish() {
			// Transformers may catch failed puts internally. Never label an
			// interrupted download as installed or retry it automatically.
			if (failure) throw failure;
			if (name === answerCache && !weightsComplete(files)) throw new ModelStorageError('Answer download incomplete.');
			if (!complete && files.size) await cache.put(marker, Response.json([...files]));
		}
	};
}

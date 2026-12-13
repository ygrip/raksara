import { pipeline } from '@huggingface/transformers';
import { ModelStorageError, searchRevision as revision } from './model-storage';
import { loadModel } from './onnx';
import type { IndexedPage } from './site';

const indexCache = 'raksara-aksa-search-index-v1';
const indexKey = '/.aksa/search-vectors-v1';
const rows: { page: IndexedPage; excerpt: string; vector: Float32Array }[] = [];

type Vectors = Map<string, number[]>;
const checkpointKey = '/.aksa/passages-partial-v1';

async function writeVectors(key: string, vectors: Vectors) {
	try {
		const storage = await caches.open(indexCache);
		await storage.put(key, Response.json({ revision, vectors: [...vectors] }));
		if (key === indexKey) await storage.delete(checkpointKey);
	} catch (error) { console.warn('[Aksa] Could not save search vectors', error); }
}

async function readVectors(key: string) {
	const saved = new Map<string, number[]>();
	try {
		const storage = await caches.open(indexCache);
		const cached = await storage.match(key);
		if (cached) {
			const data = await cached.json();
			if (data.revision === revision) {
				for (const [text, vector] of data.vectors) {
					if (typeof text === 'string' && Array.isArray(vector) && vector.length === 384 && vector.every(Number.isFinite)) saved.set(text, vector);
				}
			}
		}
	} catch (error) { console.warn('[Aksa] Could not read search vectors', error); }
	return saved;
}

async function prepare(cache: string, cachedOnly: boolean, pages: IndexedPage[]) {
	const loaded = new Map<string, number>();
	const encoder = await loadModel(cache, revision, 165_000_000, () => pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', {
		revision, device: 'wasm', dtype: 'q8',
		progress_callback(event) {
			if (event.status !== 'progress') return;
			loaded.set(event.file, event.loaded);
			const bytes = Array.from(loaded.values()).reduce((sum, n) => sum + n, 0);
			self.postMessage({ status: `Loading MiniLM · ${Math.round(bytes / 1e6)} MB`, progress: Math.min(59, Math.round(60 * bytes / 163e6)) });
		}
	}), cachedOnly);
	async function embed(text: string) {
		const tensor = await encoder(text, { pooling: 'mean', normalize: true });
		const data = Float32Array.from(tensor.data as Float32Array);
		tensor.dispose();
		return data;
	}
	const [saved, partial] = await Promise.all([readVectors(indexKey), readVectors(checkpointKey)]);
	let additions = 0;
	const current = new Map<string, number[]>();
	const total = pages.reduce((count, page) => count + Math.max(1, page.passages.length), 0);
	let changed = false;
	for (const page of pages) {
		let excerpts = page.passages;
		if (!excerpts.length) excerpts = [''];
		for (const excerpt of excerpts) {
			if (rows.length % 8 === 0) self.postMessage({
				status: `Preparing passages · ${rows.length}/${total}`,
				progress: 60 + Math.floor(39 * rows.length / total)
			});
			const text = `${page.title} ${page.category ?? ''} ${excerpt}`.trim();
			let vector = current.get(text) ?? saved.get(text) ?? partial.get(text);
			if (!vector) {
				vector = Array.from(await embed(text));
				changed = true;
				partial.set(text, vector);
				additions++;
				if (additions % 128 === 0) await writeVectors(checkpointKey, partial);
			}
			current.set(text, vector);
			rows.push({ page, excerpt, vector: Float32Array.from(vector) });
		}
	}
	if (changed || partial.size || current.size !== saved.size) await writeVectors(indexKey, current);
	if (!changed && pages.length) await embed(pages[0].title);
	return embed;
}

let embed: Awaited<ReturnType<typeof prepare>>;
async function handle({ cache, query, id, cachedOnly = false, pages = [] }: {
	cache?: string; query?: string; id?: number; cachedOnly?: boolean; pages?: IndexedPage[];
}) {
	if (cache) {
		embed = await prepare(cache, cachedOnly, pages);
		self.postMessage({ ready: true });
		return;
	}
	if (!query || !embed) return;
	const vector = await embed(query.slice(0, 240));
	const best = new Map<string, { title: string; section: string; category?: string; href: string; score: number; excerpt: string }>();
	for (const row of rows) {
		const { title, section, category, href } = row.page;
		let score = 0;
		for (let i = 0; i < vector.length; i++) score += vector[i] * row.vector[i];
		if (score < 0.4 || score <= (best.get(href)?.score ?? 0)) continue;
		best.set(href, { title, section, category, href, score, excerpt: row.excerpt });
	}
	self.postMessage({ id, results: [...best.values()].sort((a, b) => b.score - a.score).slice(0, 25) });
}
let queue = Promise.resolve();
self.onmessage = event => {
	queue = queue.then(() => handle(event.data)).catch(error => {
		console.error('[Aksa] Semantic search failed', error);
		let reason = '';
		if (error instanceof ModelStorageError) reason = error.message;
		self.postMessage({ failed: true, reason });
	});
};

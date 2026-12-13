import { pipeline } from '@huggingface/transformers';
import { ModelStorageError, searchRevision as revision } from './model-storage';
import { loadModel } from './onnx';
import { metadataUrl } from '$lib/metadata';
import { resultHref } from './search';

interface Entry { title: string; body?: string; category?: string; slug: string; section: string }
const entries: Entry[] = [];
const vectors: Float32Array[] = [];
const indexCache = 'raksara-aksa-search-index-v1';
const indexKey = '/.aksa/search-vectors-v1';
const passageVectors = new Map<string, Float32Array>();
let lastQuery = '';
let lastQueryVector: Float32Array | undefined;

async function prepare(cache: string, cachedOnly: boolean) {
	const response = await fetch(metadataUrl('search-index.json'));
	if (!response.ok) throw new Error(`Index unavailable: ${response.status}`);
	const index: { storedFields: Record<string, Entry> } = await response.json();
	entries.push(...Object.values(index.storedFields));
	const loaded = new Map<string, number>();
	const encoder = await loadModel(cache, revision, 165_000_000, () => pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', {
		revision, device: 'wasm', dtype: 'q8',
		progress_callback(event) {
			if (event.status !== 'progress') return;
			loaded.set(event.file, event.loaded);
			const bytes = Array.from(loaded.values()).reduce((sum, n) => sum + n, 0);
			const progress = Math.min(79, Math.round(80 * bytes / 163e6));
			self.postMessage({ status: `Loading model · ${Math.round(bytes / 1e6)} MB`, progress });
		}
	}), cachedOnly);
	async function embed(text: string) {
		const tensor = await encoder(text, { pooling: 'mean', normalize: true });
		const data = Float32Array.from(tensor.data as Float32Array);
		tensor.dispose();
		return data;
	}
	const saved = new Map<string, number[]>();
	let storage: Cache | undefined;
	try {
		storage = await caches.open(indexCache);
		const cached = await storage.match(indexKey);
		if (cached) {
			const data: { revision: string; vectors: [string, number[]][] } = await cached.json();
			if (data.revision === revision && Array.isArray(data.vectors)) {
				for (const [text, vector] of data.vectors) {
					if (typeof text === 'string' && Array.isArray(vector) && vector.length === 384 && vector.every(Number.isFinite)) saved.set(text, vector);
				}
			}
		}
	} catch (error) { console.warn('[Aksa] Could not read search vectors', error); }
	const current = new Map<string, number[]>();
	for (const entry of entries) {
		if (vectors.length % 5 === 0) self.postMessage({
			status: `Indexing pages · ${vectors.length}/${entries.length}`,
			progress: 80 + Math.floor(20 * vectors.length / entries.length)
		});
		let text = `${entry.title} ${entry.category ?? ''}`;
		if (entry.body) text += ' ' + entry.body.slice(0, 320);
		let vector = current.get(text) ?? saved.get(text);
		if (!vector) vector = Array.from(await embed(text));
		current.set(text, vector);
		vectors.push(Float32Array.from(vector));
	}
	try {
		await storage?.put(indexKey, Response.json({ revision, vectors: [...current] }));
	} catch (error) { console.warn('[Aksa] Could not save search vectors', error); }
	return embed;
}

let embed: Awaited<ReturnType<typeof prepare>>;
async function queryVector(query: string) {
	const text = query.slice(0, 240);
	if (lastQuery === text && lastQueryVector) return lastQueryVector;
	lastQueryVector = await embed(text);
	lastQuery = text;
	return lastQueryVector;
}
function similarity(a: Float32Array, b: Float32Array) {
	return a.reduce((sum, value, i) => sum + value * b[i], 0);
}
async function handle({ cache, query, id, cachedOnly = false, passages }: { cache?: string; query?: string; id?: number; cachedOnly?: boolean; passages?: string[] }) {
	if (cache) {
		embed = await prepare(cache, cachedOnly);
		self.postMessage({ ready: true });
		return;
	}
	if (!query || !embed) return;
	const vector = await queryVector(query);
	if (passages) {
		const scores: number[] = [];
		for (const passage of passages.slice(0, 8)) {
			const text = passage.slice(0, 600);
			let row = passageVectors.get(text);
			if (!row) {
				row = await embed(text);
				if (passageVectors.size >= 64) passageVectors.delete(passageVectors.keys().next().value!);
				passageVectors.set(text, row);
			}
			scores.push(similarity(row, vector));
		}
		self.postMessage({ id, scores });
		return;
	}
	const hits = vectors.map((row, i) => ({ entry: entries[i], score: similarity(row, vector) }))
		.filter(hit => hit.score >= 0.4).sort((a, b) => b.score - a.score).slice(0, 25);
	self.postMessage({ id, results: hits.map(({ entry, score }) => ({
		title: entry.title, section: entry.section, category: entry.category, score, href: resultHref(entry.section, entry.slug)
	})) });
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

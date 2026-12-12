import { pipeline } from '@huggingface/transformers';
import { ModelStorageError, searchRevision as revision } from './model-storage';
import { loadModel } from './onnx';
import { metadataUrl } from '$lib/metadata';
import { resultHref } from './search';

interface Entry { title: string; category?: string; slug: string; section: string }
const entries: Entry[] = [];
const vectors: Float32Array[] = [];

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
			// Leave room for WASM initialization and local indexing. The model
			// size is approximate, so only report 100% once every vector exists.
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
	for (const entry of entries) {
		if (vectors.length % 5 === 0) self.postMessage({
			status: `Indexing pages · ${vectors.length}/${entries.length}`,
			progress: 80 + Math.floor(20 * vectors.length / entries.length)
		});
		vectors.push(await embed(`${entry.title} ${entry.category ?? ''}`));
	}
	return embed;
}

let embed: Awaited<ReturnType<typeof prepare>>;
async function handle({ cache, query, id, cachedOnly = false }: { cache?: string; query?: string; id?: number; cachedOnly?: boolean }) {
	if (cache) {
		embed = await prepare(cache, cachedOnly);
		self.postMessage({ ready: true });
		return;
	}
	if (!query || !embed) return;
	const vector = await embed(query.slice(0, 240));
	// With unit-length vectors the dot product is cosine similarity.
	const hits = vectors.map((row, i) => ({
		entry: entries[i], score: row.reduce((sum, value, j) => sum + value * vector[j], 0)
	})).filter(hit => hit.score >= 0.4).sort((a, b) => b.score - a.score).slice(0, 25);
	self.postMessage({ id, results: hits.map(({ entry, score }) => ({
		title: entry.title, section: entry.section, category: entry.category, score, href: resultHref(entry.section, entry.slug)
	})) });
}
self.onmessage = event => {
	void handle(event.data).catch(error => {
		console.error('[Aksa] Semantic search failed', error);
		let reason = '';
		if (error instanceof ModelStorageError) reason = error.message;
		self.postMessage({ failed: true, reason });
	});
};

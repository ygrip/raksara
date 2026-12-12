import type { SearchDocument } from './search';

let worker: Worker | undefined;
let unavailable = false;
let serial = 0;
const pending = new Map<number, (rows: number[]) => void>();

function fallback(error: unknown) {
	console.warn('[search] SQLite unavailable; keeping fuzzy search', error);
	unavailable = true;
	worker?.terminate();
	worker = undefined;
	for (const finish of pending.values()) finish([]);
	pending.clear();
}

export function fullText(documents: SearchDocument[], terms: string[]): Promise<number[]> {
	if (unavailable || !terms.length || !documents.length) return Promise.resolve([]);
	return new Promise(resolve => {
		const id = ++serial;
		const timer = setTimeout(() => fallback('SQLite timed out'), 15000);
		pending.set(id, rows => {
			clearTimeout(timer);
			pending.delete(id);
			resolve(rows);
		});
		try {
			if (!worker) {
				worker = new Worker(new URL('./fts.worker.ts', import.meta.url), { type: 'module' });
				worker.onerror = fallback;
				worker.onmessage = ({ data }) => {
					if (data.error) return fallback(data.error);
					pending.get(data.id)?.(data.rows);
				};
				worker.postMessage({ id, terms, documents });
			} else worker.postMessage({ id, terms });
		} catch (error) { fallback(error); }
	});
}

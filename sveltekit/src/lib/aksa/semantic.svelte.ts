import { prepareSite } from './site';

export interface Match { title: string; section: string; category?: string; href: string; score: number; excerpt?: string }
import { deleteModel, searchInstalled, searchCache as cache } from './model-storage';
let worker: Worker | undefined;
let serial = 0;
const pending = new Map<number, (matches: Match[]) => void>();
export const semantic = $state({ installed: false, enabled: false, ready: false, loading: false, removing: false, progress: 0, notice: '', status: '' });

function stop() {
	worker?.terminate();
	worker = undefined;
	semantic.ready = false;
	semantic.loading = false;
	for (const resolve of pending.values()) resolve([]);
	pending.clear();
}
function failed(error: unknown) {
	console.warn('[Aksa] Falling back to keyword search', error);
	stop();
	semantic.status = 'Smarter search unavailable. Keyword search still works.';
	semantic.notice = 'I couldn’t start smart search. Keywords still work.';
}

const preference = 'aksa-smart-search';
function remember(enabled: boolean) {
	semantic.enabled = enabled;
	try { localStorage.setItem(preference, String(enabled)); }
	catch (error) { console.warn('[Aksa] Cannot save smart search preference', error); }
}

export async function restoreSemantic() {
	if (worker || semantic.removing || !window.caches) return;
	try {
		const installed = await searchInstalled();
		if (worker || semantic.removing) return;
		semantic.installed = installed;
		semantic.enabled = installed && localStorage.getItem(preference) !== 'false';
	} catch (error) { console.warn('[Aksa] Could not inspect smart search installation', error); }
}

export function toggleSemantic() {
	if (!semantic.installed) return;
	remember(!semantic.enabled);
	if (semantic.enabled) startSemantic();
	else {
		stop();
		semantic.notice = '';
		semantic.status = 'Off · model saved on this device.';
	}
}

// Only a visitor-approved first installation may fetch model weights.
export function startSemantic() {
	const cachedOnly = semantic.installed;
	if (worker || semantic.removing) return;
	try {
		if (!window.isSecureContext || !window.caches || !window.WebAssembly) throw new Error('Local model storage unavailable');
		semantic.notice = '';
		semantic.progress = 0;
		semantic.loading = true;
		semantic.status = 'Checking storage and cached files…';
		const next = new Worker(new URL('./semantic.worker.ts', import.meta.url), { type: 'module' });
		worker = next;
		next.onerror = error => { if (next === worker) failed(error); };
		next.onmessage = ({ data }) => {
			if (next !== worker) return;
			if (data.failed) {
				failed(data.reason || 'Worker failed');
				if (cachedOnly) {
					remember(false);
					void restoreSemantic();
				}
				if (data.reason) {
					semantic.status = data.reason;
					semantic.notice = data.reason;
				}
				return;
			}
			if (data.ready) {
				semantic.loading = false;
				semantic.installed = true;
				remember(true);
				semantic.ready = true;
				semantic.progress = 100;
				if (!cachedOnly) semantic.notice = 'All done! Smarter search is on.';
				semantic.status = 'Ready · multilingual search is on.';
			} else if (data.results) {
				pending.get(data.id)?.(data.results);
				pending.delete(data.id);
			} else {
				semantic.status = data.status;
				semantic.progress = Math.max(semantic.progress, data.progress ?? 0);
			}
		};
		semantic.status = 'Preparing site search…';
		void prepareSite().then(pages => {
			if (worker === next) next.postMessage({ cache, cachedOnly, pages });
		}).catch(error => {
			if (worker === next) failed(error);
		});
	} catch (error) { failed(error); }
}

export async function removeSemantic() {
	stop();
	semantic.notice = '';
	remember(false);
	semantic.removing = true;
	try {
		await deleteModel(cache);
		await caches.delete('raksara-aksa-search-index-v1');
		semantic.installed = false;
		semantic.status = 'Model removed. Keyword search is on.';
	} catch (error) {
		console.warn('[Aksa] Could not remove search cache', error);
		semantic.status = 'Search disabled. Clear site data to remove cached files.';
	} finally { semantic.removing = false; }
}

export async function related(query: string): Promise<Match[]> {
	if (!query.trim()) return [];
	if (semantic.enabled && semantic.installed && !worker) startSemantic();
	if (!worker || !semantic.ready) return [];
	const id = ++serial;
	const { promise, resolve } = Promise.withResolvers<Match[]>();
	pending.set(id, resolve);
	worker.postMessage({ id, query });
	const timeout = setTimeout(() => resolve([]), 10000);
	try { return await promise; }
	finally {
		clearTimeout(timeout);
		pending.delete(id);
	}
}

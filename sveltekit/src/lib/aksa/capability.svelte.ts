import { answerCache, answerCheckpoint, answerInstalled, deleteModel } from './model-storage';
import { restoreSemantic, semantic, startSemantic, toggleSemantic } from './semantic.svelte';
import type { Evidence } from './evidence';

const preference = 'aksa-local-answers';
export const localAnswers = $state({ enabled: false, installed: false, partial: false, loading: false, removing: false, progress: 0, notice: '', status: '' });
let worker: Worker | undefined;
let ready = false;
let serial = 0;
let pending: { id: number; question: string; passages: string[]; resolve: (text: string) => void } | undefined;
let restored: Promise<void> | undefined;

export function restoreLevel() {
	restored ??= restore();
	return restored;
}

async function restore() {
	if (!window.caches) return;
	try {
		await restoreSemantic();
		localAnswers.installed = await answerInstalled();
		localAnswers.partial = !localAnswers.installed && await caches.has(answerCache);
		if (localAnswers.partial) localAnswers.progress = await answerCheckpoint();
		localAnswers.enabled = localAnswers.installed && localStorage.getItem(preference) === 'true' && !semantic.enabled;
		if (localAnswers.partial && sessionStorage.getItem('aksa-downloading') === 'true' && !semantic.enabled) {
			start(false);
		}
	} catch (error) { console.warn('[Aksa] Could not restore answer model', error); }
}

function remember(enabled: boolean) {
	localAnswers.enabled = enabled;
	try { localStorage.setItem(preference, String(enabled)); }
	catch (error) { console.warn('[Aksa] Cannot save answer level', error); }
}

function trackTransfer(active: boolean) {
	try {
		if (active) sessionStorage.setItem('aksa-downloading', 'true');
		else sessionStorage.removeItem('aksa-downloading');
	} catch (error) { console.warn('[Aksa] Cannot track active transfer', error); }
}

function stop() {
	trackTransfer(false);
	worker?.terminate();
	worker = undefined;
	ready = false;
	localAnswers.loading = false;
	pending?.resolve('');
	pending = undefined;
}

export function chooseLevel(level: 'basic' | 'search' | 'answers') {
	stop();
	remember(false);
	localAnswers.status = '';
	semantic.status = '';
	if (level === 'search') {
		if (!semantic.enabled) startSemantic();
		return;
	}
	if (semantic.enabled) toggleSemantic();
	semantic.status = '';
	if (level === 'answers') start(localAnswers.installed);
}

function fail(reason: string) {
	stop();
	remember(false);
	localAnswers.status = reason;
	if (localAnswers.partial) {
		void answerCheckpoint().then(progress => {
			if (!worker && localAnswers.partial) localAnswers.progress = progress;
		}).catch(error => console.warn('[Aksa] Could not read checkpoint', error));
	}
	localAnswers.notice = 'Local answers unavailable. Using basic mode.';
}

function generate() {
	if (!pending || !ready) return;
	const { id, question, passages } = pending;
	worker?.postMessage({ id, question, passages });
}

function start(cachedOnly: boolean) {
	try {
		if (!window.caches || !window.WebAssembly) throw new Error('Local storage or WebAssembly unavailable');
		localAnswers.loading = true;
		localAnswers.partial = !cachedOnly;
		if (cachedOnly) localAnswers.progress = 0;
		else trackTransfer(true);
		const next = new Worker(new URL('./answer.worker.ts', import.meta.url), { type: 'module' });
		worker = next;
		next.onerror = () => {
			if (worker === next) fail('Could not start local answers. Basic mode is active.');
		};
		next.onmessage = ({ data }) => {
			if (worker !== next) return;
			if (data.failed) return fail(data.reason);
			if (data.progress !== undefined) localAnswers.progress = Math.max(localAnswers.progress, data.progress);
			if (data.ready) {
				trackTransfer(false);
				ready = true;
				localAnswers.installed = true;
				localAnswers.partial = false;
				localAnswers.loading = false;
				remember(true);
				if (!cachedOnly) localAnswers.notice = 'Qwen3 is ready. Local answers are on.';
				generate();
			} else if (pending && data.id === pending.id) {
				pending.resolve(data.text);
				pending = undefined;
			}
		};
		next.postMessage({ type: 'load', cachedOnly });
	} catch (error) {
		console.warn('[Aksa] Answer worker unavailable', error);
		fail('Local answers require browser storage and WebAssembly.');
	}
}

export async function removeAnswers() {
	stop();
	remember(false);
	localAnswers.removing = true;
	try {
		await deleteModel(answerCache);
		localAnswers.installed = false;
		localAnswers.partial = false;
		localAnswers.progress = 0;
		localAnswers.status = 'Answer model removed.';
	} catch (error) {
		console.warn('[Aksa] Answer model removal failed', error);
		localAnswers.status = 'Clear site data to remove remaining files.';
	} finally { localAnswers.removing = false; }
}

// Model text never supplies markup, actions, URLs or source identifiers.
function supported(text: string, passages: string[]) {
	if (typeof text !== 'string' || !text.trim() || text.length > 600 || /unknown|https?:|[<>\[\]]/i.test(text)) return false;
	const source = passages.join(' ').toLowerCase();
	const numbers = text.match(/\d+/g) ?? [];
	const facts = new Set(source.match(/\d+/g));
	if (numbers.some(value => !facts.has(value))) return false;
	const words = text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [];
	return words.filter(word => source.includes(word)).length >= 2;
}

export async function synthesize(question: string, data: Evidence) {
	if (!localAnswers.enabled || pending || !['Sources', 'Guide', 'ComparePair'].includes(data.layout)) return;
	if (/\b(born|birth|birthday|lahir|kelahiran|ulang tahun)\b/i.test(question)) return;
	const passages = data.citations.filter(item => item.excerpt).slice(0, 3)
		.map(item => `${item.title.slice(0, 100)}: ${item.excerpt.slice(0, 400)}`);
	if (!passages.length || (data.layout === 'ComparePair' && passages.length < 2)) return;
	if (!worker) start(true);
	if (!worker) return;
	const { promise, resolve } = Promise.withResolvers<string>();
	pending = { id: ++serial, question: question.slice(0, 300), passages, resolve };
	const timer = setTimeout(() => fail('Local answers took too long. Basic mode is active.'), 45000);
	try {
		generate();
		const text = await promise;
		if (supported(text, passages)) return text.trim();
	} finally { clearTimeout(timer); }
}

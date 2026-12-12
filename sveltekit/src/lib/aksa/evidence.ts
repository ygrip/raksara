import { metadataUrl } from '$lib/metadata';
import type { Destination } from './commands';
import { publicPath } from './page-actions';
import { resultHref } from './search';
import type { Match } from './semantic.svelte';

interface Source {
	section: string; slug: string; title: string; text: string; links: string[];
}
export interface Citation { title: string; href: string; excerpt: string }
export interface Reference { url: string; label: string; kind: string; source: Citation }
export interface Evidence { citations: Citation[]; links: Reference[] }
export const evidenceKey = Symbol('Aksa sources');

let index: Promise<Source[]> | undefined;
function published() {
	index ??= fetch(metadataUrl('answer-sources.json')).then(response => {
		if (!response.ok) throw new Error(`Sources unavailable: ${response.status}`);
		return response.json() as Promise<Source[]>;
	}).catch(error => { index = undefined; throw error; });
	return index;
}

const noise = new Set('what where when which who why how is are does do can could you about please me find show give tell the a an my his her your for of from on in to this site link links url page pages articles posts search and or apa siapa mana dimana bagaimana saya ada di dan untuk ini yang itunya dari cari buka tautan halaman tentang tolong qué dónde de el la le les der die das ist'.split(' '));
function tokens(query: string) {
	const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	return [...new Set(words.filter(word => word.length > 1 && !noise.has(word)))].slice(0, 12);
}
function coverage(text: string, words: string[]) {
	const lower = text.toLowerCase();
	return words.filter(word => lower.includes(word)).length;
}
function excerpt(text: string, words: string[]) {
	let best = '';
	let score = -1;
	for (const sentence of text.split(/\n+|(?<=[.!?。])\s+/)) {
		if (sentence.length < 25) continue;
		const relevance = coverage(sentence, words);
		if (relevance <= score) continue;
		best = sentence.trim();
		score = relevance;
		if (score === words.length) break;
	}
	if (best.length > 260) return best.slice(0, 257) + '…';
	return best;
}
function reference(raw: string, source: Citation): Reference | undefined {
	if (!URL.canParse(raw)) return;
	const url = new URL(raw);
	if (url.protocol !== 'https:' || url.username || url.password) return;
	let kind = url.hostname.replace(/^www\./, '');
	const path = url.pathname.split('/').filter(Boolean);
	if (kind === 'github.com') {
		if (path.length === 1 && !url.search) kind = 'Account';
		else if (path.length === 2) kind = 'Repository';
		else kind = 'GitHub';
	}
	return { url: url.href, label: url.host + url.pathname + url.search, source, kind };
}

export async function evidence(query: string, hits: Match[], nav: Destination[]): Promise<Evidence> {
	const sources = await published();
	const words = tokens(query);
	const ranked = new Map(hits.map((hit, index) => [hit.href, index]));
	const candidates = [];
	const references = new Map<string, Reference & { relevance: number }>();
	const host = words.find(word => ['github', 'linkedin', 'medium', 'youtube'].includes(word));
	const subject = words.filter(word => word !== host && !['account', 'profile', 'repo', 'repos', 'repository', 'repositories', 'projects', 'project', 'akun', 'profil'].includes(word));
	const wantsLinks = /\b(links?|urls?|repositories|repo|tautan|enlaces?|liens?)\b/i.test(query);
	for (const doc of sources) {
		const href = resultHref(doc.section, doc.slug);
		if (!publicPath(href)) continue;
		const title = coverage(doc.title, words);
		const body = coverage(doc.text, words);
		const rank = ranked.get(href);
		const citation = { title: doc.title, href, excerpt: '' };
		let relevance = 4 * title + body;
		if (rank !== undefined) relevance += 6 / (rank + 1);
		if (rank !== undefined || (words.length && Math.max(body, title) === words.length)) {
			candidates.push({ citation, text: doc.text, relevance });
		}
		if (!host && !wantsLinks) continue;
		for (const raw of doc.links) {
			const link = reference(raw, citation);
			if (!link) continue;
			const direct = coverage(link.label, words);
			if (!direct && !(wantsLinks && (relevance || !words.length))) continue;
			// When a service is named, exclude unrelated URLs on the same page.
			const domain = new URL(link.url).hostname.replace(/^www\./, '');
			if (host && domain !== `${host}.com`) continue;
			if (subject.length && host && !coverage(link.label + ' ' + doc.title + ' ' + doc.text, subject)) continue;
			let weight = direct * 3 + title * 4 + body;
			if (link.kind === 'Account') weight += 2;
			if (link.kind === 'Repository' && /\b(repos?|repository|repositories)\b/i.test(query)) weight += 6;
			if ((references.get(link.url)?.relevance ?? -1) < weight) references.set(link.url, { ...link, relevance: weight });
		}
	}
	const citations = candidates.sort((a, b) => b.relevance - a.relevance).slice(0, 5)
		.map(({ citation, text }) => ({ ...citation, excerpt: excerpt(text, words) }));
	for (const item of nav) {
		if (words.length && coverage(item.label, words) === words.length && !citations.some(c => c.href === item.href)) {
			citations.push({ title: item.label, href: item.href, excerpt: '' });
		}
	}
	const links = [...references.values()].sort((a, b) => b.relevance - a.relevance);
	// A personal account may be the only page that names the owner. Keep
	// repositories from that exact namespace available for filtering.
	const account = links.find(link => link.kind === 'Account');
	if (account) {
		const prefix = account.url.replace(/\/$/, '') + '/';
		for (const doc of sources) {
			for (const raw of doc.links) {
				if (!raw.startsWith(prefix) || references.has(raw)) continue;
				const citation = { title: doc.title, href: resultHref(doc.section, doc.slug), excerpt: '' };
				const repo = reference(raw, citation);
				if (repo?.kind !== 'Repository' || !publicPath(citation.href)) continue;
				const entry = { ...repo, relevance: 0 };
				references.set(repo.url, entry);
				links.push(entry);
			}
		}
	}
	return { citations, links };
}

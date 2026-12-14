import type { Destination } from './commands';
import { contextualAnswer, type RecordPage } from './context';
import { sitePages } from './site';
import type { Match } from './semantic.svelte';

export interface Citation { title: string; href: string; excerpt: string; date?: string; category?: string; headings?: string[] }
export interface Reference { url: string; label: string; kind: string; source: Citation }
export interface Evidence {
	layout: 'Sources' | 'ProjectShelf' | 'ComparePair' | 'Timeline' | 'AccountCard' | 'Guide';
	message: string;
	generated?: boolean;
	citations: Citation[];
	links: Reference[];
}
export const evidenceKey = Symbol('Aksa sources');

const noise = new Set('what where when which who why how is are does do can could you about please me find show give tell the a an my his her your for of from on in to this site link links url page pages articles posts search and or work works apa itu siapa mana dimana bagaimana saya ada di dan untuk ini yang itunya dari cari buka tautan halaman tentang tolong qué dónde de el la le les der die das ist'.split(' '));
function tokens(query: string) {
	const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	return [...new Set(words.filter(word => word.length > 1 && !noise.has(word)))].slice(0, 12);
}
function coverage(text: string, words: string[]) {
	const lower = text.toLowerCase();
	return words.filter(word => lower.includes(word)).length;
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

function linkAnswer(query: string, words: string[], pages: RecordPage[]): Evidence | undefined {
	const host = words.find(word => ['github', 'linkedin', 'medium', 'youtube'].includes(word));
	if (!host && !/\b(links?|urls?|repositories|repos?|repository|tautan|enlaces?|liens?)\b/i.test(query)) return;
	const subject = words.filter(word => word !== host && !['account', 'profile', 'repo', 'repos', 'repository', 'repositories', 'projects', 'project', 'akun', 'profil'].includes(word));
	const references = new Map<string, Reference>();
	const ordered = [...pages].sort((a, b) => coverage(b.doc.title, subject) - coverage(a.doc.title, subject));
	for (const { doc, citation } of ordered) {
		for (const raw of doc.links) {
			const link = reference(raw, citation);
			if (!link || references.has(link.url)) continue;
			if (host && new URL(link.url).hostname.replace(/^www\./, '') !== `${host}.com`) continue;
			if (subject.length && !coverage(`${doc.title} ${link.label} ${doc.text}`, subject)) continue;
			references.set(link.url, link);
		}
	}
	const links = [...references.values()];
	if (!links.length) return;
	const account = links.find(link => link.kind === 'Account' && link.source.href === '/profile/');
	if (account && !/\b(repos?|repository|repositories)\b/i.test(query)) {
		const prefix = account.url.replace(/\/$/, '') + '/';
		const related = new Map<string, Reference>();
		for (const { doc, citation } of pages) {
			for (const raw of doc.links) {
				if (!raw.startsWith(prefix)) continue;
				const repo = reference(raw, citation);
				if (repo?.kind === 'Repository') related.set(repo.url, repo);
			}
		}
		return { layout: 'AccountCard', message: `${account.source.title} · GitHub`, citations: [], links: [account, ...related.values()] };
	}
	return { layout: 'AccountCard', message: 'Links from published pages', citations: [], links };
}

// Only use semantic passages belonging to the current published page. Resolve
// title and exact-word matches locally without a second round of model calls.
function passages(words: string[], pages: RecordPage[], hits: Match[]) {
	const ranks = new Map(hits.map((hit, index) => [hit.href, { index, excerpt: hit.excerpt }]));
	const hasSemanticHits = hits.some(hit => hit.excerpt);
	const candidates = [];
	for (const page of pages) {
		const { doc, citation } = page;
		const rank = ranks.get(citation.href);
		const title = coverage(doc.title, words);
		if (!rank && !title && hasSemanticHits) continue;
		const semantic = rank?.excerpt;
		let best = '';
		let score = 0;
		for (const passage of page.passages) {
			const relevance = words.filter(word => passage.lower.includes(word)).length;
			let weight = relevance;
			if (semantic === passage.text) weight += 1.5;
			if (weight <= score) continue;
			score = weight;
			best = passage.text;
		}
		if (!score && !title) continue;
		if (!rank && Math.max(score, title) < words.length) continue;
		if (!best) best = page.passages[0]?.text ?? '';
		while (doc.title && best.startsWith(doc.title + ' ')) best = best.slice(doc.title.length).trimStart();
		let weight = title * 4 + score;
		if (rank) weight += 6 / (rank.index + 1);
		candidates.push({ citation: { ...citation, excerpt: best }, weight });
	}
	const unique = new Map<string, Citation>();
	for (const { citation } of candidates.sort((a, b) => b.weight - a.weight)) {
		if (!unique.has(citation.href)) unique.set(citation.href, citation);
		if (unique.size === 3) break;
	}
	return [...unique.values()];
}

export async function evidence(query: string, hits: Match[], nav: Destination[]): Promise<Evidence> {
	const pages = await sitePages();
	const words = tokens(query);
	const matches = new Map<string, string>();
	for (const hit of hits) {
		if (hit.excerpt) matches.set(hit.href, hit.excerpt);
	}
	const answer = contextualAnswer(query, pages, matches) ?? linkAnswer(query, words, pages);
	if (answer) return answer;
	const citations = passages(words, pages, hits);
	if (!citations.length && words.length) {
		for (const item of nav) {
			if (coverage(item.label, words) === words.length) citations.push({ title: item.label, href: item.href, excerpt: '' });
		}
	}
	if (/\b(how|cara|bagaimana)\b/i.test(query) && citations[0]?.excerpt) {
		return { layout: 'Guide', message: 'From the published guide', citations, links: [] };
	}
	return { layout: 'Sources', message: 'From the site', citations, links: [] };
}

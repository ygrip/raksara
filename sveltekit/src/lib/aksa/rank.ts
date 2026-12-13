import { fullText } from './fts';
import { loadSearchEngine, resultHref, type SearchDocument } from './search';
import { related, semantic, type Match } from './semantic.svelte';

type Candidate = Omit<Match, 'score'>;
function destination(doc: SearchDocument): Candidate {
	return { title: doc.title, category: doc.category, section: doc.section, href: resultHref(doc.section, doc.slug) };
}

// Weighted reciprocal rank fusion: BM25, fuzzy scores and cosine similarity
// have incompatible scales. Count each destination once per list. The internal
// score is relative relevance, not a probability or a percentage of words matched.
export function fuse(query: string, fuzzy: Candidate[], exact: Candidate[], meaning: Match[]) {
	const pool = new Map<string, Match>();
	let maximum = 0;
	function add(list: Candidate[], weight: number) {
		if (!list.length) return;
		maximum += weight;
		const seen = new Set<string>();
		for (const item of list) {
			if (seen.has(item.href)) continue;
			seen.add(item.href);
			const match = pool.get(item.href) ?? { ...item, score: 0 };
			if (item.excerpt) match.excerpt = item.excerpt;
			match.score += weight * 10 / (9 + seen.size);
			pool.set(item.href, match);
		}
	}
	add(fuzzy, 0.32);
	add(exact, 0.43);
	add(meaning, 0.55);
	const phrase = query.toLowerCase();
	for (const match of pool.values()) {
		const title = match.title.toLowerCase();
		match.score = 80 * match.score / maximum;
		if (title === phrase) match.score = 100;
		else if (title.includes(phrase)) match.score += 15;
	}
	return [...pool.values()].sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
		.map(hit => ({ ...hit, score: Math.round(hit.score) }));
}

export async function rankedSearch(text: string, preview?: (hits: Match[]) => void, question = text) {
	const query = text.trim().slice(0, 240);
	const terms = query.match(/[\p{L}\p{N}]+/gu)?.slice(0, 16) ?? [];
	if (!terms.length) return [];
	const { mini, documents } = await loadSearchEngine();
	const fuzzy = mini.search(query).slice(0, 50).map(hit => destination({ title: hit.title, slug: hit.slug, section: hit.section, category: hit.category }));
	if (fuzzy.length) preview?.(fuse(query, fuzzy, [], []));
	const meaning = related(question.trim().slice(0, 240));
	const rows = await fullText(documents, terms);
	const exact = rows.map(index => destination(documents[index]));
	if (semantic.ready && exact.length) preview?.(fuse(query, fuzzy, exact, []));
	return fuse(query, fuzzy, exact, await meaning);
}

import { metadataUrl } from '$lib/metadata';

export interface SearchDocument {
	title: string; section: string; slug: string; category?: string; tags?: string; body?: string;
}

export interface AnswerSource {
	section: string; slug: string; title: string; text: string; links: string[]; date?: string; category?: string; headings?: string[];
}

let sources: Promise<AnswerSource[]> | undefined;
export function loadAnswerSources(): Promise<AnswerSource[]> {
	sources ??= fetch(metadataUrl('answer-sources.json')).then(response => {
		if (!response.ok) throw new Error(`Sources unavailable: ${response.status}`);
		return response.json() as Promise<AnswerSource[]>;
	}).catch(error => { sources = undefined; throw error; });
	return sources;
}

async function readIndex() {
	const [{ default: MiniSearch }, response] = await Promise.all([
		import('minisearch'),
		fetch(metadataUrl('search-index.json')),
	]);
	if (!response.ok) throw new Error(`Search index unavailable: ${response.status}`);
	const data = await response.json();
	const documents: SearchDocument[] = Object.values(data.storedFields);
	const mini = MiniSearch.loadJS(data, {
		fields: ['title', 'body', 'tags', 'category'],
		storeFields: ['title', 'slug', 'section', 'category', 'tags', 'body'],
		searchOptions: { boost: { title: 3, tags: 2, category: 1.5 }, prefix: true, fuzzy: 0.2 }
	});
	return { mini, documents };
}

let engine: ReturnType<typeof readIndex> | undefined;
export function loadSearchEngine() {
	engine ??= readIndex().catch(error => {
		engine = undefined;
		throw error;
	});
	return engine;
}

export function resultHref(section: string, slug: string): string {
	if (section === 'blog') return `/blog/post/${slug}/`;
	if (section === 'portfolio') return `/portfolio/${slug}/`;
	if (section === 'pages') return `/${slug}/`;
	if (section === 'gallery') return '/gallery/';
	if (section === 'thoughts') return '/thoughts/';
	return '/';
}

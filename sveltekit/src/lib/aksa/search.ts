import { metadataUrl } from '$lib/metadata';

async function readIndex() {
	const [{ default: MiniSearch }, response] = await Promise.all([
		import('minisearch'),
		fetch(metadataUrl('search-index.json')),
	]);
	if (!response.ok) throw new Error(`Search index unavailable: ${response.status}`);
	return MiniSearch.loadJSON(await response.text(), {
		fields: ['title', 'body', 'tags', 'category'],
		storeFields: ['title', 'slug', 'section', 'category'],
	});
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

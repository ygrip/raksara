import { loadAnswerSources, loadSearchEngine, resultHref } from './search';
import { publicPath } from './page-actions';
import { fullText } from './fts';
import type { RecordPage } from './context';

// Split once per published document. Keep sentences together where practical
// and bound unusually long runs of Markdown, code or unpunctuated prose.
function splitPassages(text: string) {
	const passages: string[] = [];
	let rest = text.trim();
	while (rest.length > 520) {
		const window = rest.slice(0, 520);
		let end = Math.max(window.lastIndexOf('. '), window.lastIndexOf('\n')) + 1;
		if (end < 260) end = window.lastIndexOf(' ');
		if (end < 260) end = window.length;
		passages.push(rest.slice(0, end).trim());
		rest = rest.slice(end).trimStart();
	}
	if (rest) passages.push(rest);
	return passages;
}

async function collect() {
	const pages: RecordPage[] = [];
	for (const doc of await loadAnswerSources()) {
		const href = resultHref(doc.section, doc.slug);
		if (!publicPath(href)) continue;
		const citation = { title: doc.title, href, excerpt: '', date: doc.date, category: doc.category, headings: doc.headings };
		const passages = splitPassages(doc.text).map(text => ({ text, lower: text.toLowerCase() }));
		pages.push({ doc, citation, passages });
	}
	return pages;
}

let records: ReturnType<typeof collect> | undefined;
export function sitePages() {
	records ??= collect().catch(error => {
		records = undefined;
		throw error;
	});
	return records;
}

async function prepare() {
	const [pages, { documents }] = await Promise.all([sitePages(), loadSearchEngine()]);
	await fullText(documents, []);
	return pages.map(({ doc, citation, passages }) => ({
		title: doc.title, section: doc.section, category: doc.category, href: citation.href,
		passages: passages.map(item => item.text)
	}));
}

export type IndexedPage = Awaited<ReturnType<typeof prepare>>[number];
let preparation: ReturnType<typeof prepare> | undefined;
export function prepareSite() {
	preparation ??= prepare().catch(error => {
		preparation = undefined;
		throw error;
	});
	return preparation;
}

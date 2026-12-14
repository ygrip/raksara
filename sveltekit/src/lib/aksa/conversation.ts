import { profileIntroduction, type RecordPage } from './context';
import type { Citation, Evidence } from './evidence';
import { sitePages } from './site';

const recent = /\b(latest|newest|most recent(?:ly)?|recent(?:ly)?|last|terbaru(?:nya)?|terakhir(?:nya)?|paling baru)\b/i;
const project = /\b(projects?|built|build|created|portfolio|portofolio|proyek(?:nya)?|karya(?:nya)?)\b/i;
const article = /\b(articles?|posts?|blog|artikel|tulisan)\b/i;
const previousItem = /^(?:and |what about |show me |how about )?(?:what came before (?:that|it)|the previous one|the one before (?:that|it)|previous project|yang sebelumnya|sebelumnya)$/i;

function countRequested(text: string) {
	const number = text.match(/\b(\d{1,2})\b/);
	if (number) return Math.max(1, Number(number[1]));
	if (/\b(two|dua)\b/i.test(text)) return 2;
	if (/\b(three|tiga)\b/i.test(text)) return 3;
	if (/\b(five|lima|projects|articles|posts|beberapa)\b/i.test(text)) return 5;
	return 1;
}

function byDate(pages: RecordPage[], section: string) {
	return pages.filter(({ doc }) => doc.section === section && doc.date && doc.date !== '1970-01-01' && Number.isFinite(Date.parse(doc.date)))
		.sort((a, b) => Date.parse(b.doc.date!) - Date.parse(a.doc.date!));
}

function single(item: Citation, message: string): Evidence {
	return { layout: 'Sources', message, citations: [item], links: [] };
}

function published(page: RecordPage): Citation {
	return { ...page.citation, excerpt: page.doc.text.split('\n')[0].slice(0, 320) };
}

async function followUp(text: string, previous: Evidence): Promise<Evidence | undefined> {
	const items = previous.citations;
	if (previous.layout === 'Timeline') {
		const ordinal = text.match(/^(?:what about |how about |tell me about |jelaskan )?(?:the |yang )?(first|second|third|pertama|kedua|ketiga)(?: one)?$/i);
		if (ordinal) {
			const position = ['first', 'second', 'third', 'pertama', 'kedua', 'ketiga'].indexOf(ordinal[1].toLowerCase()) % 3;
			const item = items[position];
			if (item) return single(item, `${item.title} · ${item.date}`);
		}
	}
	if (items.length !== 1) return;
	const item = items[0];
	if (/^(tell me more|go on|what else|more details|jelaskan lebih lanjut|selengkapnya)$/i.test(text)) {
		const page = (await sitePages()).find(page => page.citation.href === item.href);
		if (!page) return;
		const index = page.passages.findIndex(part => item.excerpt && part.text.endsWith(item.excerpt));
		let next = page.passages[index + 1];
		if (!item.excerpt && previous.message === 'That’s all I found on this page.') return previous;
		if (next?.text === item.excerpt) next = page.passages[index + 2];
		if (next) {
			let excerpt = next.text;
			if (item.excerpt && excerpt.startsWith(item.excerpt)) excerpt = excerpt.slice(item.excerpt.length).trim();
			if (excerpt) return single({ ...item, excerpt }, `More about ${item.title}`);
		}
		return single({ ...item, excerpt: '' }, 'That’s all I found on this page.');
	}
	if (!item.href.startsWith('/portfolio/') && !item.href.startsWith('/blog/post/')) return;
	if (/^(what does (it|this project) do|what is (it|that) about|what is it|apa itu|apa fungsinya|tentang apa)$/i.test(text)) {
		return single(item, `About ${item.title}`);
	}
	if (item.date && /^(when was (it|that|this) published|when was that|publication date|kapan diterbitkan)$/i.test(text)) {
		return single({ ...item, excerpt: '' }, `${item.title} was published on ${item.date}.`);
	}
}

// Resolve factual requests before ranking. Publication order comes from the
// current site snapshot, never a model's memory or the order of search hits.
export async function directAnswer(question: string, previous?: Evidence): Promise<Evidence | undefined> {
	const text = question.trim().replace(/[?!.]+$/, '').trim();
	if (previous) {
		const answer = await followUp(text, previous);
		if (answer) return answer;
	}
	const prior = previous?.citations[0];
	if (prior && previousItem.test(text)) {
		let section = '';
		if (prior.href.startsWith('/portfolio/')) section = 'portfolio';
		if (prior.href.startsWith('/blog/post/')) section = 'blog';
		if (!section) return;
		const ordered = byDate(await sitePages(), section);
		const index = ordered.findIndex(page => page.citation.href === prior.href);
		if (index < 0) return;
		const older = ordered.slice(index + 1).find(page => page.doc.date !== prior.date);
		if (!older) return single({ ...prior, excerpt: '' }, 'I couldn’t find an earlier dated entry.');
		return single(published(older), `Before ${prior.title}: ${older.doc.title} · ${older.doc.date}`);
	}
	if (!recent.test(text)) return profileIntroduction(text);
	let section = '';
	let label = '';
	if (project.test(text) && !article.test(text)) {
		section = 'portfolio';
		label = 'project';
	} else if (article.test(text)) {
		section = 'blog';
		label = 'article';
	} else return;
	const pages = byDate(await sitePages(), section);
	const count = countRequested(text);
	if (!pages.length) return { layout: 'Sources', message: `I couldn’t verify a publication date for any ${label}.`, citations: [], links: [] };
	const top = pages[0];
	if (count === 1 && top.doc.date !== pages[1]?.doc.date) {
		return single(published(top), `The latest published ${label} is ${top.doc.title} · ${top.doc.date}.`);
	}
	let selected = pages.slice(0, count);
	let message = `Recently published ${label}s`;
	if (count === 1) {
		selected = pages.filter(page => page.doc.date === top.doc.date);
		message = `These ${label}s share the latest publication date.`;
	}
	return { layout: 'Timeline', message, citations: selected.map(published), links: [] };
}

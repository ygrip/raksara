import type { Citation, Evidence } from './evidence';
import type { AnswerSource } from './search';
import { sitePages } from './site';

export interface RecordPage { doc: AnswerSource; citation: Citation; passages: { text: string; lower: string }[] }

const projects = /\b(projects?|portfolio|portofolio|proyek|karya)\b/i;
const compare = /\b(compare|comparison|versus|vs|difference|bandingkan|beda|perbedaan)\b/i;
const birth = /\b(born|birthday|birth|lahir|kelahiran|ulang tahun)\b/i;

function normalize(value: string) {
	return value.toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function withContext(query: string, previous?: Evidence) {
	const first = previous?.citations[0];
	if (!first) return query;
	if (previous?.layout === 'ComparePair') {
		const second = previous.citations[1];
		if (!second) return query;
		if (/\b(first one|former|yang pertama)\b/i.test(query)) return query.replace(/\b(first one|former|yang pertama)\b/i, first.title);
		if (/\b(second one|latter|yang kedua)\b/i.test(query)) return query.replace(/\b(second one|latter|yang kedua)\b/i, second.title);
		if (/\b(which one|both|these two|them|keduanya|mana yang)\b/i.test(query)) return `${query} (${first.title} vs ${second.title})`;
		return query;
	}
	if (previous?.layout === 'ProjectShelf' && /\b(he|his|dia)\b/i.test(query)) return query.replace(/\b(he|his|dia)\b/i, 'the author');
	if (previous?.layout === 'ProjectShelf') return query;
	if (/^(what about |how about |and |lalu )?(its |the )?(repository|repo|github|links?|source code|tautan)\??$/i.test(query)) {
		return `${first.title} ${query.replace(/^(what about |how about |and |lalu )?(its |the )?/i, '')}`;
	}
	if (/^(tell me more|more details|explain further|jelaskan lebih lanjut|selengkapnya)[?.!]*$/i.test(query)) return `${first.title} — ${query}`;
	if (/\b(it|its|this project|that project|proyek ini)\b/i.test(query) && !/^(open|go|show|buka)\b/i.test(query)) {
		return query.replace(/\b(it|its|this project|that project|proyek ini)\b/i, first.title);
	}
	if (first.href === '/profile/') return query.replace(/\b(he|his|dia)\b/i, first.title);
	return query;
}

// Direct identity lookups need neither a search ranking nor a generated paraphrase.
export async function profileIntroduction(query: string): Promise<Evidence | undefined> {
	const match = normalize(query).match(/^(?:who is|who s|siapa|siapakah|tell me about|ceritakan tentang|about|tentang) (.+)$/);
	if (!match) return;
	const profile = (await sitePages()).find(page => page.citation.href === '/profile/');
	if (!profile) return;
	const name = normalize(profile.doc.title);
	const subject = match[1];
	if (!name || !(subject === name || name.startsWith(subject + ' ') || /^(the author|author|penulis)$/.test(subject))) return;

	const intro = overview(profile);
	// Keep complete opening sentences, not the next section's heading.
	const sentences = intro.excerpt.match(/[^.!?]+[.!?]+(?=\s|$)/gu);
	if (sentences?.length) intro.excerpt = sentences.slice(0, 3).join('').trim();
	if (!intro.excerpt) return;
	return { layout: 'Sources', message: 'From the profile', citations: [intro], links: [] };
}

function profileBirth(profile: RecordPage): Evidence {
	// Never infer personal facts from a publication date, age or other people's posts.
	const fact = profile.doc.text.split(/\n+|(?<=[.!?])\s+/).find(sentence =>
		birth.test(sentence) && /\d/.test(sentence) && /\b(i was born|my (birthday|date of birth)|saya lahir|tanggal lahir|date of birth|born:|birthday:)\s*/i.test(sentence)
	);
	let message = 'I checked the published profile, but I couldn’t verify a birth date.';
	if (fact && fact.length < 300) message = fact;
	return { layout: 'Sources', message, citations: [profile.citation], links: [] };
}

function overview(page: RecordPage) {
	return { ...page.citation, excerpt: page.doc.text.split('\n')[0].slice(0, 320) };
}

function projectDetail(page: RecordPage, query: string, matches: Map<string, string>) {
	const subject = normalize(page.doc.title);
	const terms = normalize(query).replace(subject, '').split(' ').filter(word => word.length > 3);
	let best = matches.get(page.citation.href);
	let score = 0;
	for (const passage of page.passages) {
		const count = terms.filter(word => passage.lower.includes(word)).length;
		if (count > score) {
			best = passage.text;
			score = count;
		}
	}
	if (!best) best = page.passages[0]?.text;
	return { ...page.citation, excerpt: best ?? '' };
}

export function contextualAnswer(query: string, pages: RecordPage[], matches: Map<string, string>): Evidence | undefined {
	const phrase = ` ${normalize(query)} `;
	const profile = pages.find(page => page.citation.href === '/profile/');
	const owner = profile && normalize(profile.doc.title).split(' ').some(word => word.length > 2 && phrase.includes(` ${word} `));
	if (profile && (owner || /\b(profile|profil|author|penulis)\b/i.test(query))) {
		if (birth.test(query)) return profileBirth(profile);
		if (/\b(who|siapa|about|tentang)\b/i.test(query) && !projects.test(query) && !/\b(github|links?|linkedin)\b/i.test(query)) {
			return { layout: 'Sources', message: 'From the profile', citations: [overview(profile)], links: [] };
		}
	}
	const portfolio = pages.filter(page => page.doc.section === 'portfolio');
	const named = portfolio.filter(page => phrase.includes(` ${normalize(page.doc.title)} `));
	named.sort((a, b) => phrase.indexOf(normalize(a.doc.title)) - phrase.indexOf(normalize(b.doc.title)));
	if (compare.test(query)) {
		if (!named.length) return;
		let message = 'I could only verify one of those projects in the portfolio.';
		if (named.length > 1) message = 'Here’s how the projects differ, from their published descriptions.';
		return { layout: 'ComparePair', message, citations: named.map(page => projectDetail(page, query, matches)), links: [] };
	}
	if (/\b(github|links?|repos?|repository|repositories|tautan|urls?)\b/i.test(query)) return;
	if (!named.length && projects.test(query) && (owner || /\b(list|show|all|portfolio|portofolio|daftar|semua|his|your)\b/i.test(query))) {
		return { layout: 'ProjectShelf', message: `I found ${portfolio.length} published projects.`, citations: portfolio.map(overview), links: [] };
	}
	if (named.length === 1 && /^(what (is|are)|apa itu|tell me about|explain|jelaskan) /i.test(query)) {
		const page = named[0];
		if (normalize(query).endsWith(normalize(page.doc.title))) {
			return { layout: 'Sources', message: 'From the portfolio', citations: [overview(page)], links: [] };
		}
	}
	if (named.length === 1 && !birth.test(query) && /\b(how|why|features?|technology|stack|details|more|bagaimana|kenapa|fitur|lanjut|selengkapnya)\b/i.test(query)) {
		return { layout: 'Sources', message: 'From the portfolio', citations: [projectDetail(named[0], query, matches)], links: [] };
	}

}

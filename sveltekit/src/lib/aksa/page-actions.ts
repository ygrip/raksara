// Only navigate to published content. Never simulate a click, submit a form,
// follow an external link or execute instructions found in page text.
export function publicPath(href: string) {
	if (!href.startsWith('/') || href.startsWith('//')) return;
	try {
		const url = new URL(href, location.origin);
		if (url.origin !== location.origin || /^\/(admin|api|_app|auth)(\/|$)/i.test(decodeURIComponent(url.pathname))) return;
		if (/\.[a-z0-9]+$/i.test(url.pathname)) return;
		return url.pathname + url.search + url.hash;
	} catch { return; }
}

const excluded = '[hidden],[inert],[aria-hidden=true],dialog,form,nav,script,style,textarea,[contenteditable],.aksa-launch,.thought';
export function contentLinks() {
	const links = new Map<string, string>();
	for (const link of document.querySelectorAll<HTMLAnchorElement>('#content a[href]:not([download])')) {
		if (link.closest(excluded) || !link.getClientRects().length || link.origin !== location.origin) continue;
		const href = publicPath(link.pathname + link.search + link.hash);
		if (!href || link.pathname === location.pathname || links.has(href)) continue;
		const name = link.querySelector('h2,h3,.post-card-title')?.textContent ?? link.innerText;
		links.set(href, name.trim());
	}
	return Array.from(links, ([href, label]) => ({ href, label }));
}

export function scrollPage(direction: 'top' | 'bottom' | 'up' | 'down', still: boolean) {
	let top = 0;
	const distance = Math.round(innerHeight * 0.76);
	if (direction === 'bottom') top = document.documentElement.scrollHeight;
	if (direction === 'down') top = scrollY + distance;
	if (direction === 'up') top = scrollY - distance;
	let behavior: ScrollBehavior = 'smooth';
	if (still) behavior = 'instant';
	window.scrollTo({ top, behavior });
}

let clear: (() => void) | undefined;
export function highlightText(query: string) {
	const main = document.querySelector('main#content');
	if (!main || !query.trim()) return false;
	const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
	const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
	const pattern = new RegExp(escaped, 'giu');
	const matches: Range[] = [];
	for (let node = walker.nextNode(); node && matches.length < 100; node = walker.nextNode()) {
		const parent = node.parentElement;
		if (!parent || parent.closest(excluded)) continue;
		for (const match of (node.nodeValue ?? '').matchAll(pattern)) {
			const range = new Range();
			range.setStart(node, match.index);
			range.setEnd(node, match.index + match[0].length);
			if (!range.getClientRects().length || getComputedStyle(parent).visibility !== 'visible') continue;
			matches.push(range);
			if (matches.length >= 100) break;
		}
	}
	const first = matches[0];
	if (!first) return false;
	clear?.();
	const rect = first.getBoundingClientRect();
	window.scrollBy({ top: rect.top + rect.height / 2 - innerHeight / 2, behavior: 'instant' });
	const parent = first.startContainer.parentElement;
	if (CSS.highlights && typeof Highlight !== 'undefined') {
		CSS.highlights.set('aksa-find', new Highlight(...matches));
	} else parent?.classList.add('aksa-target');
	const timer = setTimeout(clearHighlight, 6500);
	function clearHighlight() {
		clearTimeout(timer);
		CSS.highlights?.delete('aksa-find');
		parent?.classList.remove('aksa-target');
		clear = undefined;
	}
	clear = clearHighlight;
	return true;
}

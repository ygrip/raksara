export interface Destination { label: string; href: string }
export interface Section { label: string; node: HTMLElement }

export function sections(): Section[] {
	const headings = document.querySelectorAll<HTMLElement>('#content :is(h1,h2,h3)');
	return Array.from(headings)
		.filter(node => node.getClientRects().length && !node.closest('[hidden], [aria-hidden=true], form, dialog'))
		.map(node => ({ label: node.innerText.trim(), node }))
		.filter(section => section.label);
}

export function reveal(node: HTMLElement) {
	if (!node.isConnected) return;
	if (!node.hasAttribute('tabindex')) {
		node.tabIndex = -1;
		node.addEventListener('blur', () => node.removeAttribute('tabindex'), { once: true });
	}
	node.focus({ preventScroll: true });
	node.scrollIntoView({ block: 'center', behavior: 'instant' });
	node.classList.add('aksa-target');
	setTimeout(() => node.classList.remove('aksa-target'), 2400);
}

export function localDestinations(nav: Destination[]) {
	return nav.filter(({ href }) => {
		if (!href.startsWith('/')) return false;
		const url = new URL(href, location.origin);
		return url.origin === location.origin && !url.pathname.startsWith('/admin');
	});
}

export function command(input: string, destinations: Destination[], headings: Section[]) {
	const query = input.trim().replace(/[?.!]$/, '');
	const text = query.toLowerCase();
	if (/^(summari[sz]e|summary|ringkas)( this (page|article))?$/.test(text)) return { type: 'summary' } as const;
	if (/^(open )?search$/.test(text)) return { type: 'search', query: '' } as const;
	const name = text.replace(/^(open|show me|go to|take me to|jump to|scroll to|highlight|buka)\s+(the |your )?/, '');
	const page = destinations.find(item => item.label.toLowerCase() === name);
	if (page && !/^(highlight|scroll|jump)/.test(text)) return { type: 'page', href: page.href } as const;
	const section = headings.find(item => item.label.toLowerCase() === name);
	if (section) return { type: 'heading', node: section.node } as const;
	if (name.length >= 2 && name !== text) {
		const match = headings.find(item => item.label.toLowerCase().includes(name));
		if (match) return { type: 'heading', node: match.node } as const;
	}
	return { type: 'search', query: query.replace(/^(search( for)?|find( articles about)?|cari)\s+/i, '') } as const;
}

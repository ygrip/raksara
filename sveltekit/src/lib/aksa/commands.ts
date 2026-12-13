import { listingCommand } from './listing';
import { contentLinks, publicPath } from './page-actions';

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
	return nav.filter(item => publicPath(item.href));
}

const scrollCommands = {
	top: /^(scroll (to (the )?)?top|ke atas sekali|(?:gulir )?ke (?:awal|paling atas)|ir arriba|al inicio|tout en haut|ganz nach oben)$/,
	bottom: /^(scroll (to (the )?)?(bottom|end)|(?:gulir )?ke (?:akhir|paling bawah)|al final|tout en bas|ganz nach unten)$/,
	up: /^(scroll up|(?:gulir|geser) (ke )?atas|sube|monte|nach oben)$/,
	down: /^(scroll( down)?|(?:gulir|geser) (ke )?bawah|baja|descends|nach unten)$/
} as const;
const openVerb = /^(open|show me|go to|take me to|buka|bukakan|tampilkan|abre|abrir|ouvre|ouvrir|öffne|zeige)\s+(?:(?:the|your|el|la|le|les|die|das|den)\s+)?/i;
const pageNames: Record<string, string> = {
	beranda: 'home', inicio: 'home', accueil: 'home', startseite: 'home',
	portofolio: 'portfolio', portafolio: 'portfolio', galeri: 'gallery', galería: 'gallery', galerie: 'gallery',
	profil: 'profile', perfil: 'profile', dokumentasi: 'documentation', documentación: 'documentation', dokumentation: 'documentation',
	kategori: 'categories', categorías: 'categories', catégories: 'categories', kategorien: 'categories'
};
const ordinals = [
	/^(1|1st|first|pertama|primer|primero|premier|erste[snr]?)$/,
	/^(2|2nd|second|kedua|segundo|deuxième|zweite[snr]?)$/,
	/^(3|3rd|third|ketiga|tercero?|troisième|dritte[snr]?)$/
];
function numbered(name: string) {
	const parts = name.split(/\s+/);
	if (parts.length !== 2) return;
	for (const noun of parts) {
		const ordinal = parts.find(part => part !== noun);
		const index = ordinals.findIndex(pattern => pattern.test(ordinal ?? ''));
		if (index < 0) continue;
		if (/^(result|hasil|resultado|résultat|ergebnis)$/.test(noun)) return { type: 'result', index } as const;
		if (/^(element|item|link|card|post|article|elemen|kartu|tautan|artikel|elemento|enlace|élément|lien)$/.test(noun)) return { type: 'element', index } as const;
	}
}

function themeCommand(text: string) {
	if (/^(how (can i|do i|to)|cara|bagaimana|gimana|cómo|comment|wie)\b.*\b(theme|dark mode|light mode|tema|mode gelap|mode terang|thème|design)\b/.test(text)) {
		return { type: 'themeHelp' } as const;
	}
	if (/^(change|switch|toggle|ganti|ubah) (the |my )?(theme|tema)$/.test(text)) {
		return { type: 'themeToggle' } as const;
	}
	const request = text.replace(/^(can you |could you |please |tolong )+/, '');
	const mode = request.match(/^(?:(?:change|switch|set|enable|turn on|use|make|ganti|ubah|aktifkan|pakai|cambia|activa|passe|active|wechsle) )?(?:(?:the|my|site|it|to|mode|theme|tema|tampilan|ke|jadi|menjadi|el|a|al|modo|en|au|le|thème|zum|den) )*(dark|light|gelap|terang|oscuro|claro|sombre|clair|dunkel|hell)(?: mode| theme| modus|modus)?$/);
	if (!mode) return;
	if (['dark', 'gelap', 'oscuro', 'sombre', 'dunkel'].includes(mode[1])) return { type: 'theme', mode: 'dark' } as const;
	return { type: 'theme', mode: 'light' } as const;
}

export function command(input: string, destinations: Destination[], headings: Section[]) {
	const query = input.trim().replace(/^(please|tolong|mohon|por favor|bitte)\s+/i, '').replace(/[?.!]$/, '');
	const text = query.toLowerCase().replace(/\s+/g, ' ');
	const control = themeCommand(text) ?? listingCommand(query);
	if (control) return control;
	if (/^(?:(?:enter|enable|start|open|turn on|switch to|masuk|masuk ke|aktifkan|buka|activa|activar|active|aktiviere) )?(?:the )?(?:read(?:ing|er)? mode|mode baca|modo de lectura|mode lecture|lesemodus)(?: on)?$/.test(text)) {
		return { type: 'reading', enabled: true } as const;
	}
	if (/^(?:(?:exit|leave|disable|stop|close|turn off|keluar dari|keluar|matikan|nonaktifkan|desactiva|désactive|deaktiviere) (?:the )?(?:read(?:ing|er)? mode|mode baca|modo de lectura|mode lecture|lesemodus)|read(?:ing|er)? mode off)$/.test(text)) {
		return { type: 'reading', enabled: false } as const;
	}
	if (/^(what is this (page|article) about|apa isi halaman ini|de qué trata esta página|résume cette page)$/.test(text)) return { type: 'summary' } as const;
	if (/^(summari[sz]e|summary|ringkas|rangkum|resume|résume|zusammenfassen)( this (page|article)| halaman ini| artikel ini)?$/.test(text)) return { type: 'summary' } as const;
	if (/^(open search|search|buka pencarian|abre búsqueda|ouvre la recherche|öffne suche)$/.test(text)) return { type: 'search', query: '' } as const;
	for (const direction of Object.keys(scrollCommands) as (keyof typeof scrollCommands)[]) {
		if (scrollCommands[direction].test(text)) return { type: 'scroll', direction } as const;
	}
	const highlight = query.match(/^(?:highlight|find and highlight|find (?:text|on (?:this )?page)|sorot|tandai|cari dan sorot|cari teks|resalta|destaca|surligne|markiere)\s+(.+)$/i);
	if (highlight) return { type: 'highlight', query: highlight[1].replace(/^["“]|["”]$/g, '') } as const;
	const opening = openVerb.test(text);
	let name = text.replace(openVerb, '').replace(/^(jump to|scroll to|gulir ke)\s+(the )?/, '');
	if (opening) {
		const number = numbered(name.replace('search result', 'result').replace('hasil pencarian', 'hasil'));
		if (number) return number;
		name = name.replace(/^(page|halaman|página|seite)\s+|\s+page$/g, '');
	}
	const label = pageNames[name] ?? name;
	const page = destinations.find(item => item.label.toLowerCase() === label || item.href.replaceAll('/', '') === label);
	if (page && !/^(scroll|jump|gulir)/.test(text)) return { type: 'page', href: page.href } as const;
	if (opening) {
		const link = contentLinks().find(item => item.label.toLowerCase() === name);
		if (link) return { type: 'page', href: link.href } as const;
	}
	const section = headings.find(item => item.label.toLowerCase() === name);
	if (section) return { type: 'heading', node: section.node } as const;
	if (name.length >= 2 && name !== text) {
		const matches = headings.filter(item => item.label.toLowerCase().includes(name));
		if (matches.length === 1) return { type: 'heading', node: matches[0].node } as const;
		if (matches.length > 1) return { type: 'ambiguous', labels: matches.map(item => item.label) } as const;
	}
	if (opening) return { type: 'open', query: name } as const;
	if (/^(jump to|scroll to|gulir ke)\s+/.test(text)) return { type: 'highlight', query: name } as const;
	return { type: 'search', query: query.replace(/^(search( for)?|find( articles about)?|cari|busca|buscar|cherche|recherche|suche)\s+/i, '') } as const;
}

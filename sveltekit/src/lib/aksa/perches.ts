import type { Point } from './flight';

// Toe pads are 1.41 units below origin at resting zoom 1.24 in a six-unit
// viewport. The curved claws reach slightly over the edge.
export const perchSize = 94;
export const foot = perchSize * 0.79;

let measure: CanvasRenderingContext2D | null;
function inkInset(node: HTMLElement, rect: DOMRect) {
	measure ??= document.createElement('canvas').getContext('2d');
	if (!measure) return 0;
	const style = getComputedStyle(node);
	measure.font = [style.fontWeight, style.fontSize, style.fontFamily].join(' ');
	const metrics = measure.measureText(node.textContent?.trim().slice(0, 40) || 'M');
	const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = metrics;
	if (!Number.isFinite(ascent + descent)) return 0;
	return Math.max(0, (rect.height + ascent - descent) / 2 - metrics.actualBoundingBoxAscent);
}
const actions = '.home-btn-primary, .home-section-header > a, .portfolio-card-links > a, .article-share-btn';
const cards = '.post-card, .portfolio-card, .home-info-card, .thought-card, .gallery-card, .home-link-item';
const headings = 'main h1, main h2, main h3';
const chips = '#taxonomy-results .blog-dir-chip, .chip, .portfolio-card-tags .tag, .post-card-tags .tag, .home-info-card-tags .tag, .article-tags .tag';
const obstacles = 'a,button,input,textarea,select,summary,[role=button],h1,h2,h3,p';

export interface Perch {
	node: HTMLElement;
	kind: 'button' | 'heading' | 'card' | 'chip' | 'tag';
	fromRight: boolean;
}

export function perchPoint(target: Perch): Point | undefined {
	if (!target.node.isConnected) return;
	let rect = target.node.getBoundingClientRect();
	let inset = 0;
	if (target.kind === 'heading') {
		const line = document.createRange();
		line.selectNodeContents(target.node);
		const first = Array.from(line.getClientRects()).find(box => box.width > 20);
		if (!first) return;
		rect = first;
		inset = inkInset(target.node, first);
	}
	const y = rect.top + inset - foot;
	let ceiling = 26;
	if (matchMedia('(max-width: 1023px)').matches) ceiling = 80;
	if (!rect.width || !rect.height || y < ceiling || rect.top > innerHeight - 36) return;
	if (target.kind === 'chip' || target.kind === 'tag' || rect.width < perchSize) {
		const x = Math.max(4, Math.min(innerWidth - perchSize - 4, rect.left + (rect.width - perchSize) / 2));
		return { x, y };
	}
	let x = rect.left + 3;
	if (target.fromRight) x = rect.right - perchSize - 3;
	if (x < 4 || x + perchSize > innerWidth - 4) return;
	return { x, y };
}

export function hidingPoint(target: Perch, owl: HTMLElement): { point: Point; side: number } | undefined {
	if (target.kind !== 'card' || !target.node.isConnected) return;
	const rect = target.node.getBoundingClientRect();
	const sides = [-1, 1];
	if (Math.random() < 0.5) sides.reverse();
	for (const side of sides) {
		let x = rect.left - perchSize * 0.65;
		if (side === 1) x = rect.right - perchSize * 0.35;
		const minY = Math.max(80, rect.top + 8);
		const maxY = Math.min(innerHeight - foot - 8, rect.bottom - foot - 8);
		if (x < 4 || x + perchSize > innerWidth - 4 || maxY < minY) continue;
		const y = minY + Math.random() * (maxY - minY);
		let clear = true;
		for (const fraction of [0.15, 0.4, 0.6]) {
			let visibleX = x + perchSize * fraction;
			if (side === 1) visibleX = x + perchSize * (1 - fraction);
			for (const height of [0.2, 0.5, 0.8]) {
				const hits = document.elementsFromPoint(visibleX, y + foot * height);
				if (hits.some(node => !owl.contains(node) && node.closest('a,button,input,textarea,select,summary,[role=button],h1,h2,h3,p'))) clear = false;
			}
		}
		if (clear) return { point: { x, y }, side };
	}
}

function clearAbove(point: Point, owl: HTMLElement, target: Perch) {
	for (const dx of [9, perchSize / 2, perchSize - 9]) {
		for (const dy of [10, foot / 2, foot - 8]) {
			const stack = document.elementsFromPoint(point.x + dx, point.y + dy);
			for (const el of stack) {
				if (owl.contains(el)) continue;
				if (el.closest('input,select,button,textarea,.dir-controls,.component-list-search-wrap')) return false;
				if (target.kind === 'tag' && el.closest('.taxonomy-result-count')) continue;
				if (target.kind === 'chip' && target.node.closest('a, p')?.contains(el)) continue;
				if (el.closest(obstacles) && !target.node.contains(el)) return false;
			}
		}
	}
	return true;
}

// Cap the edge displacement at three pixels. The tilt ends before the peck
// and yields immediately to pointer or keyboard interaction.
export function tiltOnLanding(target: Perch) {
	const node = target.node;
	const width = node.offsetWidth;
	const offset = width / 2 - (perchSize / 2 + 3);
	if (target.kind !== 'button' || offset < 12 || node.matches(':hover,:focus-within')) return;
	let degrees = Math.min(2, 340 / width) * (0.65 + Math.random() * 0.35);
	if (!target.fromRight) degrees *= -1;
	const tilt = node.animate(
		[0, degrees, -degrees * 0.36, degrees * 0.12, 0].map(value => ({ rotate: `${value}deg` })),
		{ duration: 540, easing: 'ease-out' }
	);
	const interrupt = () => tilt.cancel();
	node.addEventListener('pointerenter', interrupt);
	node.addEventListener('focusin', interrupt);
	function cleanup() {
		node.removeEventListener('pointerenter', interrupt);
		node.removeEventListener('focusin', interrupt);
	}
	tilt.onfinish = cleanup;
	tilt.oncancel = cleanup;
	return tilt;
}

// Only scan for a new landing on takeoff, not on every animation frame.
export function findPerch(owl: HTMLElement, current?: Perch, onlyTags = false, release?: Point): Perch | undefined {
	const choices: Perch[] = [];
	let closest: Perch | undefined;
	let reach = 200;
	let selector = `${actions}, ${cards}, ${headings}, ${chips}`;
	if (onlyTags) selector = '#taxonomy-results .blog-dir-chip';
	for (const node of document.querySelectorAll<HTMLElement>(selector)) {
		if (node === current?.node || node.matches(':focus-within, :disabled, [aria-disabled=true]')) continue;
		const bounds = node.getBoundingClientRect();
		if (!bounds.width || bounds.top < foot || bounds.top >= innerHeight || node.closest('[inert], [aria-hidden=true]')) continue;
		let kind: Perch['kind'] = 'card';
		if (node.matches(actions)) kind = 'button';
		else if (node.matches(headings)) kind = 'heading';
		else if (node.matches('.blog-dir-chip')) kind = 'tag';
		else if (node.matches(chips)) kind = 'chip';
		const firstSide = Math.random() < 0.5;
		for (const fromRight of [firstSide, !firstSide]) {
			const target = { node, kind, fromRight };
			const point = perchPoint(target);
			if (!point) continue;
			let distance = 0;
			if (release) {
				distance = Math.hypot(point.x - release.x, point.y - release.y);
				if (distance >= reach) continue;
			}
			const hits = document.elementsFromPoint(point.x + perchSize / 2, point.y + foot + 10);
			if (!hits.some(hit => node.contains(hit)) || !clearAbove(point, owl, target)) continue;
			if (release) {
				closest = target;
				reach = distance;
				continue;
			}
			choices.push(target);
			break;
		}
	}
	if (release) return closest;
	const tags = choices.filter(choice => choice.kind === 'tag');
	const different = choices.filter(choice => choice.kind !== current?.kind);
	let pool = choices;
	if (different.length) pool = different;
	if (tags.length) pool = tags;
	else if (!current && choices.some(choice => choice.node.matches('.home-btn-primary'))) {
		return choices.find(choice => choice.node.matches('.home-btn-primary'));
	} else if (current?.kind === 'button' && choices.some(choice => choice.kind === 'card')) {
		pool = choices.filter(choice => choice.kind === 'card');
	}
	return pool[Math.floor(Math.random() * pool.length)];
}

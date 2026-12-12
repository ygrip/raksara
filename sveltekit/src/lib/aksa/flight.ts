export type Point = { x: number; y: number };

export function restingWidth() {
	return Math.min(126, Math.max(96, innerWidth * 0.09));
}

export function bounds(owl: HTMLElement, width = owl.offsetWidth) {
	let left = 4;
	const sidebar = document.getElementById('sidebar');
	if (sidebar && matchMedia('(min-width: 1024px)').matches) {
		left = sidebar.getBoundingClientRect().right + 4;
	}
	return { left, right: innerWidth - width - 4, bottom: innerHeight - width * 0.79 };
}

export function clampPoint(owl: HTMLElement, x: number, y: number): Point {
	const { left, right, bottom } = bounds(owl);
	return { x: Math.max(left, Math.min(right, x)), y: Math.max(68, Math.min(bottom, y)) };
}

// Prefer clear space across the owl's hit area, not just its centre.
function edgeScore(owl: HTMLElement, point: Point, width: number) {
	let score = 0;
	for (const dx of [0.2, 0.5, 0.8]) {
		for (const dy of [0.2, 0.5, 0.8]) {
			const stack = document.elementsFromPoint(point.x + width * dx, point.y + width * 0.79 * dy);
			const page = stack.find(node => !owl.contains(node));
			if (page?.closest('input,select,textarea,summary,button,[role=button],.dir-controls,.component-list-search-wrap')) return Infinity;
			if (page?.closest('a')) score += 12;
			else if (page?.closest('h1,h2,h3,p,li,pre,td')) score++;
		}
	}
	return score;
}

// Only the horizontal coordinate is negotiable on the ground. Never
// park an idle owl in an arbitrary gap halfway up the viewport.
export function ground(owl: HTMLElement, left: boolean, preferredX?: number): Point {
	const width = restingWidth();
	const area = bounds(owl, width);
	let first = area.right;
	if (left) first = area.left;
	if (preferredX !== undefined) first = Math.max(area.left, Math.min(preferredX, area.right));
	const spots = [first, area.left + area.right - first, area.right, area.left];
	for (let x = area.left + width; x < area.right; x += width / 2) spots.push(x);
	let best = { x: first, y: area.bottom };
	let lowest = Infinity;
	for (const x of new Set(spots)) {
		const point = { x, y: area.bottom };
		const score = edgeScore(owl, point, width);
		if (score < lowest) {
			best = point;
			lowest = score;
		}
		if (!score) break;
	}
	return best;
}

// Give the owl time to sight the next perch and crouch before leaving it.
export function jump(owl: HTMLElement, from: Point, to: Point) {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const distance = Math.hypot(dx, dy);
	const height = Math.min(62, Math.min(from.y, to.y) - 12, 22 + distance * 0.13);
	const frames: Keyframe[] = [
		{ offset: 0, transform: `translate(${-dx}px,${-dy}px)` },
		{ offset: 0.22, transform: `translate(${-dx}px,${-dy}px) scale(1.025,.92)` }
	];
	for (let step = 1; step <= 36; step++) {
		const t = step / 36;
		const arc = 4 * t * (1 - t);
		const x = dx * (t - 1);
		const y = dy * (t - 1) - height * arc;
		const lean = Math.sign(dx) * 6 * arc * (1 - t);
		frames.push({ offset: 0.22 + 0.78 * t, transform: `translate(${x}px,${y}px) rotate(${lean}deg)` });
	}
	return owl.animate(frames, { duration: 560 + Math.min(270, distance * 0.85) });
}

export function glide(owl: HTMLElement, from: Point, to: Point, loop: boolean) {
	const area = bounds(owl);
	const inset = (area.right - area.left) * (0.12 + Math.random() * 0.22);
	let across = area.left + inset;
	if (from.x < (area.left + area.right) / 2) across = area.right - inset;
	const lift = innerHeight * (0.18 + Math.random() * 0.26);
	let rise = Math.min(from.y, to.y) - lift;
	if (loop && from.y < innerHeight * 0.44) rise = from.y + lift;
	rise = Math.max(90, Math.min(area.bottom - 24, rise));
	const swoop = (Math.random() - 0.5) * 150;
	const bankAngle = 8 + Math.random() * 12;
	const dx = to.x - from.x;
	// Only circle back when the destination is on the takeoff side.
	const circle = loop && Math.abs(dx) < (area.right - area.left) * 0.25;
	// Wings open in the rig. Vary apparent distance independently of the
	// bank, returning to true size at each end so the feet meet the perch.
	const approachFirst = Math.random() < 0.5;
	const depth = 0.35 + Math.random() * 0.14;
	const frames = [];
	const top = Math.min(68, from.y, to.y);
	const bottom = Math.max(area.bottom, from.y, to.y);
	// Sample a smooth arc in viewport coordinates. The transparent canvas moves,
	// not the document; the final CSS position is already the landing point.
	for (let i = 0; i <= 60; i++) {
		const t = i / 60;
		const arc = Math.sin(Math.PI * t);
		let x = from.x + (to.x - from.x) * t;
		let y = from.y + (to.y - from.y) * t;
		if (circle) x += (across - x) * arc;
		y += (rise - y) * arc + Math.sin(t * Math.PI * 2) * arc * swoop;
		const bank = Math.sign(dx) * Math.sin(2 * Math.PI * t) * bankAngle;
		let distance = Math.sin(2 * Math.PI * t);
		if (!approachFirst) distance *= -1;
		const scale = 1 + arc * (0.34 + depth * distance);
		frames.push({ transform: `translate3d(${x - to.x}px,${Math.max(top, Math.min(bottom, y)) - to.y}px,0) rotate(${bank}deg) scale(${scale})` });
	}
	let duration = 1250;
	if (loop) duration = 2300;
	const motion = owl.animate(frames, { duration, delay: 160, fill: 'backwards', easing: 'cubic-bezier(.37,0,.63,1)' });
	function heading() {
		if (!circle) return Math.tanh(dx / 65);
		// Horizontal tangent of the same arc as the DOM animation. Look
		// slightly ahead so the head leads the turn at the far side.
		const t = Math.min(1, (motion.effect?.getComputedTiming().progress ?? 0) + 0.05);
		const speed = dx * (1 - Math.sin(Math.PI * t)) + (across - from.x - dx * t) * Math.PI * Math.cos(Math.PI * t);
		return Math.tanh(speed / 140);
	}
	return { motion, heading };
}

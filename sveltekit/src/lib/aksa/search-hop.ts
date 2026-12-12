// The search panel starts at 12vh. Keep the toes on its rim, independently
// of the results height, without moving the input or delaying modal focus.
export function searchHop(node: HTMLElement, arriving: boolean, side: number) {
	const rect = node.getBoundingClientRect();
	const size = Math.min(104, innerHeight * 0.12);
	const center = innerWidth / 2 + side * Math.min(innerWidth * 0.24, 165);
	const dx = center - rect.left - rect.width / 2;
	let toes = rect.width * 0.79;
	if (node.matches('.perched,.grounded')) toes = rect.height;
	const dy = innerHeight * 0.12 - rect.top - toes;
	const scale = size / rect.width;
	function pose(x: number, y: number, rotation: number, squash = 1) {
		return `translate(${x}px,${y}px) rotate(${rotation}deg) scale(${scale},${scale * squash})`;
	}
	if (arriving) {
		const motion = node.animate([
			{ transform: pose(side * 80, -size * 0.51, side * 11), opacity: 0 },
			{ transform: pose(side * 44, -size * 0.62, side * 6), opacity: 1, offset: 0.32, easing: 'ease-in' },
			{ transform: pose(0, 0, 0, 0.91), offset: 0.76, easing: 'ease-out' },
			{ transform: pose(0, -3, 0, 1.02), offset: 0.89 },
			{ transform: 'none' }
		], { duration: 540 });
		return { motion, direction: -side };
	}
	// The normal launcher is already back at its destination in layout.
	// Animate from the rim to that destination, ending with a soft landing.
	const direction = -Math.sign(dx);
	const motion = node.animate([
		{ transform: pose(dx, dy, 0) },
		{ transform: pose(dx, dy, 0, 0.91), offset: 0.18, easing: 'ease-out' },
		{ transform: pose(dx * 0.78, dy - Math.min(24, size * 0.24), direction * 9), offset: 0.39, easing: 'cubic-bezier(.37,0,.22,1)' },
		{ transform: 'scale(1.04,.92)', offset: 0.89 },
		{ transform: 'none' }
	], { duration: 680 });
	return { motion, direction };
}

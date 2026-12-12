// Carry a pair of neighbouring chips through a reversible swap. Individual
// translate leaves their CSS hover transforms and the document order intact.
export const chipDuration = 2000;

export interface ChipLift {
	motion: Animation;
	direction: number;
	cancel: () => void;
}

export function carryChip(owl: HTMLElement, chip: HTMLElement, onRelease: () => void): ChipLift | undefined {
	const bounds = chip.getBoundingClientRect();
	const animations: Animation[] = [];
	const group = chip.parentElement;
	if (!group || group.matches(':hover,:focus-within')) return;
	const neighbour = [chip.nextElementSibling, chip.previousElementSibling].find(node => {
		if (!node?.matches('.tag,.chip')) return false;
		const other = node.getBoundingClientRect();
		return other.width && Math.abs(other.top - bounds.top) < 3 && Math.abs(other.left - bounds.left) < 165;
	});
	let distance = 0;
	let reverse = 0;
	if (neighbour) {
		const other = neighbour.getBoundingClientRect();
		if (other.left > bounds.left) {
			distance = other.right - bounds.right;
			reverse = bounds.left - other.left;
		} else {
			distance = other.left - bounds.left;
			reverse = bounds.right - other.right;
		}
	}
	function move(node: Element, x: number, lift: number) {
		// Leave a beat to open the wings, then carry along two shallow arcs.
		const frames = [];
		for (let i = 0; i <= 60; i++) {
			const offset = i / 60;
			let progress = Math.min(1, Math.max(0, (offset - 0.05) / 0.38));
			if (offset > 0.5) progress = Math.min(1, Math.max(0, (0.93 - offset) / 0.38));
			const dx = x * progress * progress * (3 - 2 * progress);
			const dy = lift * Math.sin(Math.PI * progress);
			frames.push({ offset, translate: `${dx}px ${dy}px` });
		}
		animations.push(node.animate(frames, { duration: chipDuration }));
	}
	move(owl, distance, -24);
	move(chip, distance, -24);
	if (neighbour) move(neighbour, reverse, 5);
	function cancel() {
		animations[0].onfinish = null;
		for (const animation of animations) animation.cancel();
		onRelease();
		group?.removeEventListener('focusin', cancel);
		group?.removeEventListener('pointerenter', cancel);
	}
	group.addEventListener('focusin', cancel);
	group.addEventListener('pointerenter', cancel);
	animations[0].onfinish = cancel;
	return { motion: animations[0], direction: Math.sign(distance), cancel };
}

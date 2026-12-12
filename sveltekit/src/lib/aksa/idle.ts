// Measure visitor inactivity, not time since the owl last moved.
export function watchIdle(show: (form: string) => void) {
	const phases = [
		{ after: 45000, form: 'Orb' },
		{ after: 15000, form: 'Droplet' },
		{ after: 1800, form: 'Orb' },
		{ after: 1800, form: 'Guide' },
	];
	let timer: ReturnType<typeof setTimeout>;
	let lastActivity = performance.now();
	let phase = 0;
	function advance() {
		const next = phases[phase];
		if (!next) return;
		if (phase === 0) {
			const remaining = next.after - (performance.now() - lastActivity);
			if (remaining > 0) {
				timer = setTimeout(advance, remaining);
				return;
			}
		}
		show(next.form);
		phase++;
		if (phase < phases.length) timer = setTimeout(advance, phases[phase].after);
	}
	function activity() {
		lastActivity = performance.now();
		if (!phase) return;
		clearTimeout(timer);
		phase = 0;
		show('Full');
		advance();
	}
	const events = ['pointermove', 'pointerdown', 'keydown', 'scroll', 'wheel', 'focusin'];
	for (const event of events) window.addEventListener(event, activity, { passive: true, capture: true });
	advance();
	return () => {
		clearTimeout(timer);
		for (const event of events) window.removeEventListener(event, activity, true);
		show('Full');
	};
}

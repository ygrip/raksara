// SPDX-License-Identifier: CC0-1.0
// Original procedural Aksa cues, no samples. https://creativecommons.org/publicdomain/zero/1.0/
export function createSounds() {
	const context = new AudioContext();
	const output = context.createGain();
	output.gain.value = 0.22;
	output.connect(context.destination);
	const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
	const data = noise.getChannelData(0);
	for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

	function envelope(start: number, duration: number, volume: number) {
		const gain = context.createGain();
		gain.gain.setValueAtTime(0, start);
		gain.gain.linearRampToValueAtTime(volume, start + duration * 0.23);
		gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
		gain.connect(output);
		return gain;
	}
	function tone(start: number, frequency: number, end: number, duration: number) {
		const voice = context.createOscillator();
		voice.frequency.setValueAtTime(frequency, start);
		voice.frequency.exponentialRampToValueAtTime(end, start + duration);
		voice.connect(envelope(start, duration, 0.27));
		voice.start(start);
		voice.stop(start + duration);
	}
	function rustle(start: number, frequency: number, duration: number) {
		const source = context.createBufferSource();
		source.buffer = noise;
		const filter = context.createBiquadFilter();
		filter.type = 'bandpass';
		filter.frequency.setValueAtTime(frequency, start);
		filter.frequency.exponentialRampToValueAtTime(frequency * 0.33, start + duration);
		source.connect(filter).connect(envelope(start, duration, 0.48));
		source.start(start, Math.random() * 0.5, duration);
	}
	return {
		async enable() {
			await context.resume();
		},
		play(cue: 'flight' | 'idle' | 'page' | 'answer') {
			if (context.state !== 'running' || document.hidden) return;
			const now = context.currentTime;
			switch (cue) {
				case 'flight':
					for (let i = 0; i < 6; i++) rustle(now + i * 0.49, 930 + i * 45, 0.36);
					break;
				case 'page':
					rustle(now, 4200, 0.18);
					rustle(now + 0.11, 2400, 0.32);
					break;
				case 'idle':
					tone(now, 530, 395, 0.24);
					tone(now + 0.29, 450, 340, 0.38);
					break;
				case 'answer':
					tone(now, 660, 690, 0.14);
					tone(now + 0.09, 880, 900, 0.3);
			}
		},
		close: () => context.close()
	};
}

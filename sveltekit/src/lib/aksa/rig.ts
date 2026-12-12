import * as T from 'three';
import { buildLaras } from './laras';
export interface Pose {
	mood: string;
	form: string;
	angle: number;
	still: boolean;
}
export function mountOwl(canvas: HTMLCanvasElement) {
	const renderer = new T.WebGLRenderer({
		canvas,
		alpha: true,
		antialias: true,
		powerPreference: 'low-power',
	});
	const scene = new T.Scene(),
		camera = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 80);
	camera.position.set(0, 0.18, 20);
	camera.lookAt(0, 0, 0);
	const pi = Math.PI,
		{ sin, cos } = Math;
	const {
		root,
		body,
		head,
		eyes,
		feet,
		wings,
		book,
		page,
		companions,
		floor,
		reflection,
		enamel,
		shadow,
		glass,
		rim,
		iris,
		fill,
	} = buildLaras(scene);
	let pose: Pose = { mood: 'Idle', form: 'Full', angle: 22, still: false };
	let frame = 0,
		last = 0,
		previous = '',
		elapsed = 0,
		extension = 0,
		turn = 0,
		tilt = 0,
		nod = 0,
		zoom = 1,
		flight = 0,
		clock = 0;
	let width = 1,
		height = 1,
		until = 0,
		disposed = false;
	const motion = matchMedia('(prefers-reduced-motion: reduce)');
	function resize() {
		width = Math.max(canvas.clientWidth, 1);
		height = Math.max(canvas.clientHeight, 1);
		renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
		renderer.setSize(width, height, false);
		camera.left = (-3 * width) / height;
		camera.right = -camera.left;
		camera.top = 3;
		camera.bottom = -3;
		camera.updateProjectionMatrix();
		wake();
	}
	function colorsChanged() {
		const color = new T.Color(getComputedStyle(document.body).getPropertyValue('--accent').trim());
		enamel.color.copy(color);
		glass.color.copy(color).lerp(new T.Color(0xd4faff), 0.13);
		shadow.color.copy(color).multiplyScalar(0.42);
		rim.color.copy(color).lerp(new T.Color(0xfff6c9), 0.48);
		iris.color.copy(color).lerp(new T.Color(0xffb94a), 0.26);
		if (document.documentElement.dataset.theme === 'light') fill.intensity = 1.18;
		else fill.intensity = 1.55;
		wake();
	}
	function poseWings(amount: number, phase: number, flight: number, reading: boolean) {
		const lift = sin(phase),
			fold = 1 - amount;
		for (const w of wings) {
			// Rest folds the wing around the flank; the leading edge clears the neck.
			w.folded.visible = !reading && fold > 0.36;
			const tuck = Math.max(0, (fold - 0.36) / 0.64);
			w.folded.scale.setScalar(tuck);
			w.folded.position.set(0.79 * (1 - tuck), -0.38 * (1 - tuck), -0.26 * (1 - tuck));
			w.shoulder.position.set(0.716 + 0.028 * fold, -0.054 - 0.146 * fold, 0.018 - 0.09 * fold);
			w.shoulder.rotation.set(
				-0.88 * flight,
				1.55 * fold,
				-0.905 * fold + amount * (0.17 + 0.55 * lift),
				'YXZ',
			);
			w.shoulder.scale.set(1 - 0.085 * fold, 1 - 0.1 * fold, 1);
			if (reading) {
				w.shoulder.position.set(0.752, -0.145, 0.166);
				w.shoulder.rotation.set(-0.843, 0.04, -1.58, 'XZY');
			}
			let sweep = 0.57 * fold;
			if (reading) sweep = 0.14;
			w.elbow.rotation.set(0.095 * fold, sweep, -0.24 * fold + amount * (-0.04 + 0.34 * sin(phase - 0.49)));
			w.wrist.rotation.set(-0.12, 0.17 * fold, 0.12 * fold + amount * (0.1 + 0.43 * sin(phase - 0.92)));
			w.primary.forEach((f, i) => {
				f.rotation.z = -i * (0.017 + 0.122 * amount) + 0.05 * amount;
				f.scale.x = 0.34 + 0.66 * amount;
				f.position.y = -i * (0.013 + 0.028 * amount);
			});
			w.secondary.forEach((f, i) => {
				f.rotation.z = -0.19 + amount * (-1.21 + i * 0.11);
				f.scale.x = 0.43 + 0.57 * amount;
			});
			w.elbow.scale.x = 0.69 + 0.31 * amount;
			w.wrist.visible = reading || amount > 0.09;
		}
	}
	function wake() {
		if (!disposed && !frame && !document.hidden) frame = requestAnimationFrame(draw);
	}
	function draw(now: number) {
		frame = 0;
		const { form, mood, angle, still } = pose;
		const frozen = still || motion.matches;
		if (frozen) elapsed = 0;
		if (!frozen && now - last < 33) {
			wake();
			return;
		}
		root.visible = !companions[form];
		for (const [key, obj] of Object.entries(companions)) obj.visible = key === form;
		let dt = Math.min(0.15, (now - last) / 1000);
		last = now;
		if (frozen) dt = 0;
		if (companions[form]) {
			const obj = companions[form];
			obj.rotation.y = (angle * pi) / 180;
			obj.scale.setScalar(Math.min(1.38, (width / height) * 1.39));
			floor.visible = false;
			renderer.render(scene, camera);
			return;
		}
		floor.visible = true;
		if (previous !== mood) {
			elapsed = 0;
			previous = mood;
		}
		clock += dt;
		elapsed += dt;
		let ease = 1 - Math.exp(-6 * dt);
		if (frozen) ease = 1;
		const flying = mood === 'Traveling' && elapsed < 3.15,
			reading = mood === 'Reading',
			thinking = mood === 'Thinking';
		let target = 0,
			roll = 0,
			pitch = 0,
			yaw = (angle * pi) / 180,
			eye = 1,
			phase = 0;
		if (flying || mood === 'Spread') target = 1;
		if (['Awake', 'Excited', 'Playful', 'Helpful'].includes(mood)) target = 0.72;
		if (flying) phase = elapsed * 12.4;
		if (mood === 'Excited') phase = elapsed * 8.8;
		if (frozen) phase = 1.14;
		if (thinking) {
			roll = 0.19;
			pitch = -0.17;
			yaw += 0.24 + 0.17 * sin(elapsed * 1.6);
		}
		if (mood === 'Confused') roll = -0.41;
		if (mood === 'Curious') roll = 0.32;
		if (mood === 'Listening') {
			roll = -0.23;
			yaw -= 0.5;
		}
		if (mood === 'Sleeping') {
			pitch = 0.29;
			eye = 0.046;
		}
		if (mood === 'Sleepy') {
			eye = 0.44;
			pitch = 0.17;
		}
		if (mood === 'Proud') pitch = -0.23;
		if (mood === 'Embarrassed') {
			pitch = 0.33;
			roll = 0.16;
		}
		if (reading) pitch = 0.29 + 0.042 * sin(elapsed * 2.1);
		if (mood === 'Playful') roll = -0.22;
		if (!frozen && clock % 4.6 > 4.39) eye *= Math.max(0.055, Math.abs((clock % 4.6) - 4.49) * 10);
		extension += (target - extension) * ease;
		turn += (yaw - turn) * ease;
		tilt += (roll - tilt) * ease;
		nod += (pitch - nod) * ease;
		let travel = 0;
		if (flying) travel = 1;
		flight += (travel - flight) * ease;
		let viewScale = Math.min(1.29, (width / height) * 1.48);
		if (form === 'Mini') viewScale = 132 / height;
		if (form === '60px') viewScale = 90 / height;
		viewScale = Math.min(
			viewScale,
			((width / height) * 2.7) / (1.16 + extension * 2.44),
			2.46 / (1.98 + extension * 1.27),
		);
		if (flying) viewScale *= 0.77;
		zoom += (viewScale - zoom) * ease;
		if (zoom > viewScale) zoom = viewScale;
		const path = sin(elapsed * 1.25),
			direction = cos(elapsed * 1.25);
		let pathX = flight * path * Math.max(0, camera.right - zoom * (3.15 - 1.05 * Math.abs(direction))),
			pathY = flight * (0.28 * sin(2.5 * elapsed) + 0.09 * sin(phase - 1.1));
		if (frozen) {
			pathX = 0;
			pathY = 0;
		}
		root.position.set(pathX, pathY, 0);
		root.scale.setScalar(zoom);
		root.rotation.y = turn * (1 - flight) + flight * (direction * 0.92 + turn * 0.35);
		root.rotation.z = -0.15 * flight * path;
		body.rotation.x = flight * 0.99;
		head.rotation.set(nod - 0.86 * flight, (yaw - turn) * 0.19 + 0.1 * sin(turn) * (1 - flight), tilt);
		if (!frozen) body.position.y = 0.014 * sin(clock * 2.4);
		if (thinking) {
			head.rotation.y += 0.25 * sin(elapsed * 1.45);
			head.rotation.z += 0.06 * cos(elapsed * 2);
		}
		eyes.forEach((obj, i) => {
			let h = eye;
			if (mood === 'Playful' && i === 1) h = 0.06;
			if (mood === 'Confused' && i === 0) h = 0.66;
			if (mood === 'Surprised') h = 1.08;
			obj.scale.y = h;
		});
		for (const foot of feet) foot.rotation.x = flight * 1.15;
		poseWings(extension, phase, flight, reading);
		book.visible = reading;
		if (reading) {
			let u = Math.min(1, Math.max(0, (elapsed - 1.22) / 1.35));
			if (frozen) u = 0.52;
			page(u * u * (3 - 2 * u));
		}
		floor.position.x = root.position.x;
		floor.position.y = root.position.y - 1.94 * zoom;
		floor.scale.x = zoom * 0.9;
		floor.material.opacity = 0.18 * (1 - flight);
		renderer.render(scene, camera);
		if (!frozen && (now < until || flight > 0.008 || (reading && elapsed < 2.6))) wake();
	}
	const observer = new ResizeObserver(resize);
	observer.observe(canvas);
	document.addEventListener('raksara-theme-change', colorsChanged);
	document.addEventListener('visibilitychange', wake);
	motion.addEventListener('change', wake);
	colorsChanged();
	resize();
	return {
		update(next: Pose) {
			if (next.mood !== pose.mood || next.form !== pose.form) elapsed = 0;
			pose = next;
			until = performance.now() + 4600;
			wake();
		},
		destroy() {
			disposed = true;
			observer.disconnect();
			cancelAnimationFrame(frame);
			document.removeEventListener('raksara-theme-change', colorsChanged);
			document.removeEventListener('visibilitychange', wake);
			motion.removeEventListener('change', wake);
			const geometries = new Set<T.BufferGeometry>();
			const materials = new Set<T.Material>();
			scene.traverse((node) => {
				if (node instanceof T.Mesh) {
					geometries.add(node.geometry);
					for (const m of [node.material].flat()) materials.add(m);
				}
			});
			for (const geometry of geometries) geometry.dispose();
			for (const material of materials) material.dispose();
			reflection.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
}

import * as T from './gl';
import { buildLaras } from './laras';
import { chipDuration, type ChipLift } from './chips';
export interface Pose {
	lift?: ChipLift;
	heading?: () => number;
	engaged?: boolean;
	perched?: boolean;
	mood: string;
	form: string;
	angle: number;
	still: boolean;
}
export function mountOwl(canvas: HTMLCanvasElement, firstFrame?: () => void) {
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
		brows,
		feet,
		tailFan,
		wings,
		openBook,
		page,
		companions,
		floor,
		reflection,
		vanes,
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
		bookAmount = 0,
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
	let flutterRate = 12;
	let outgoing = 'Full';
	let changedAt = -Infinity;
	function render() {
		renderer.render(scene, camera);
		if (!firstFrame || renderer.getContext().isContextLost()) return;
		firstFrame();
		firstFrame = undefined;
	}
	function draw(now: number) {
		frame = 0;
		const { form, mood, angle, still } = pose;
		const frozen = still || motion.matches;
		if (frozen) elapsed = 0;
		// Keep the conversation alive beyond the short pose-transition budget.
		// A settled listening pose needs fewer frames than an active gesture.
		let frameInterval = 33;
		if (pose.engaged && now > until) frameInterval = 65;
		if (!frozen && now - last < frameInterval) {
			wake();
			return;
		}
		let progress = Math.max(0, Math.min(1, (now - changedAt) / 720));
		if (frozen) progress = 1;
		const blend = progress * progress * (3 - 2 * progress);
		let owlSize = 1;
		if (companions[form]) {
			owlSize = 0;
			if (!companions[outgoing]) owlSize = 1 - blend;
		} else if (companions[outgoing]) owlSize = blend;
		root.visible = owlSize > 0.001;
		for (const [key, obj] of Object.entries(companions)) {
			let amount = 0;
			if (key === form) amount = blend;
			else if (key === outgoing) amount = 1 - blend;
			obj.visible = amount > 0.001;
			if (!obj.visible) continue;
			const size = Math.min(1.38, (width / height) * 1.39) * Math.sqrt(amount);
			obj.rotation.y = (angle * pi) / 180 + (1 - amount) * pi;
			obj.scale.set(size, size * (1 + 0.24 * sin(amount * pi)), size);
		}
		if (progress < 1) wake();
		let dt = Math.min(0.15, (now - last) / 1000);
		last = now;
		if (frozen) dt = 0;
		if (!root.visible) {
			floor.visible = false;
			render();
			return;
		}
		floor.visible = false;
		if (previous !== mood) {
			elapsed = 0;
			previous = mood;
		}
		clock += dt;
		elapsed += dt;
		let ease = 1 - Math.exp(-6 * dt);
		if (frozen) ease = 1;
		const flying = mood === 'Traveling',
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
		if (flying) {
			phase = elapsed * 12.4;
			if (pose.heading) yaw = pose.heading() * 1.04;
		}
		if (mood === 'Jumping') {
			pitch = 0.15;
			roll = -0.09 * sin(yaw);
		}
		if (mood === 'Excited') phase = elapsed * 8.8;
		if (pose.lift && !frozen) {
			// Read the chip's animation clock so throttled frames cannot drift
			// away from pickup, touchdown or the return trip.
			const progress = Number(pose.lift.motion.currentTime) / chipDuration;
			const beat = (progress % 0.5) * 2;
			let direction = pose.lift.direction;
			if (progress >= 0.5) direction *= -1;
			const effort = T.MathUtils.smoothstep(beat, 0, 0.12) * (1 - T.MathUtils.smoothstep(beat, 0.66, 0.92));
			target = 0.65 * effort;
			phase = 6 * pi * beat + 0.38 * sin(2 * pi * beat);
			yaw = direction * 0.48;
			roll = -direction * 0.105 * effort;
			pitch = 0.24 - 0.13 * effort;
		}
		if (mood === 'Carried' && !frozen) {
			const burst = 0.5 + 0.5 * cos(elapsed * 5.2);
			target = 0.32 + burst * 0.51;
			phase = elapsed * flutterRate + sin(elapsed * 7);
			roll = -0.36 + 0.16 * sin(elapsed * 4);
			pitch = -0.12;
		}
		if (frozen) phase = 1.14;
		if (thinking) {
			roll = 0.19;
			pitch = -0.17;
			yaw += 0.24 + 0.17 * sin(elapsed * 1.6);
		}
		if (mood === 'Confused') roll = -0.41;
		if (mood === 'Curious') roll = 0.32;
		if (mood === 'Listening') roll = -0.23;
		if (pose.engaged && !frozen) {
			const side = Math.sign(angle);
			if (reading) {
				// Follow a line of text, then glance up before turning the page.
				const line = elapsed % 3.8;
				const glance = T.MathUtils.smoothstep(line, 1.8, 2.2) - T.MathUtils.smoothstep(line, 2.8, 3.4);
				pitch = 0.27 - 0.39 * glance;
				yaw = 0.17 * sin(line * 3.3) + side * 0.24 * glance;
				roll = -0.08 * cos(line * 3.3);
			}
			if (mood === 'Listening' || mood === 'Helpful') {
				// Look between the visitor and the response, leading with the head.
				const attention = T.MathUtils.smoothstep(sin(elapsed * 1.55 - 0.6), -0.55, 0.68);
				yaw *= 0.14 + attention;
				roll = side * (0.19 * cos(elapsed * 1.8) + 0.055 * sin(elapsed * 3.7));
				pitch = -0.13 * attention + 0.065 * sin(elapsed * 2.8);
				if (mood === 'Helpful') {
					// Present the answer with one soft beat, then tuck the wings.
					target = 0.64 * (1 - T.MathUtils.smoothstep(elapsed, 0.34, 1.05));
					phase = elapsed * 5.4;
					pitch += 0.22 * sin(Math.min(pi, elapsed * 4.5));
				}
			}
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
		if (mood === 'Pecking') pitch = 0.95;
		if (mood === 'Embarrassed') {
			pitch = 0.33;
			roll = 0.16;
		}
		if (reading) pitch = 0.29 + 0.042 * sin(elapsed * 2.1);
		if (mood === 'Playful') roll = -0.22;
		if (!frozen && clock % 4.6 > 4.39) eye *= Math.max(0.055, Math.abs((clock % 4.6) - 4.49) * 10);
		let wingEase = ease;
		if (pose.lift) wingEase = 1 - Math.exp(-18 * dt);
		extension += (target - extension) * wingEase;
		let turnEase = ease;
		if (!frozen && (flying || mood === 'Jumping' || pose.lift || mood === 'Proud')) {
			turnEase = 1 - Math.exp(-17 * dt);
		}
		turn += (yaw - turn) * turnEase;
		tilt += (roll - tilt) * ease;
		nod += (pitch - nod) * ease;
		let travel = 0;
		if (flying) travel = 1;
		flight += (travel - flight) * ease;
		// The surface occludes the tail, not the curved talons. Clear the
		// residual flight pitch as soon as the DOM reaches the landing edge.
		tailFan.visible = !pose.perched;
		if (pose.perched) flight = 0;
		let viewScale = Math.min(1.29, (width / height) * 1.48);
		if (form === 'Mini') viewScale = 132 / height;
		if (form === '60px') viewScale = 90 / height;
		viewScale = Math.min(
			viewScale,
			((width / height) * 2.7) / (1.16 + extension * 2.44),
			2.46 / (1.98 + extension * 1.27),
		);
		// The wider chip stage accommodates the wings without lifting the feet off the chip.
		if (pose.lift) viewScale = 2.46 / 1.98;
		if (flying) viewScale *= 0.94;
		zoom += (viewScale - zoom) * ease;
		if (zoom > viewScale) zoom = viewScale;
		// Viewport travel belongs to the DOM; only wing beats move the rig locally.
		root.position.set(0, flight * 0.09 * sin(phase - 1.1), 0);
		const scale = zoom * Math.sqrt(owlSize);
		root.scale.setScalar(scale);
		if (pose.perched) {
			// The DOM pivot is 79% down a six-unit stage. Counter the changing
			// wing-fit zoom so the toe pads stay on that pivot as the wings fold.
			const toeDepth = 1.24 + 0.166;
			root.position.y = toeDepth * scale - 6 * (0.79 - 0.5);
		}
		root.rotation.y = turn;
		root.rotation.z = -0.12 * flight * sin(turn);
		body.rotation.x = flight * 0.99;
		if (mood === 'Pecking') body.rotation.x = 0.42;
		head.rotation.set(nod - 0.86 * flight, (yaw - turn) * 0.19 + 0.1 * sin(turn) * (1 - flight), tilt);
		if (!frozen) body.position.y = 0.014 * sin(clock * 2.4);
		if (thinking) {
			head.rotation.y += 0.25 * sin(elapsed * 1.45);
			head.rotation.z += 0.06 * cos(elapsed * 2);
		}
		eyes.forEach((obj, i) => {
			let h = eye;
			if (mood === 'Playful' && i === 1) h = 0.06;
			if ((mood === 'Confused' || mood === 'Carried') && i === 0) h = 0.66;
			if (mood === 'Surprised' || (mood === 'Carried' && i === 1)) h = 1.08;
			obj.scale.y = 0.86 * h;
			let lift = 0;
			if (['Curious', 'Listening', 'Excited', 'Surprised'].includes(mood)) lift = 0.095;
			if ((mood === 'Carried' || mood === 'Confused') && i === 1) lift = 0.14;
			if (mood === 'Playful' && !i) lift = 0.12;
			brows[i].position.y += (lift - 0.059 - brows[i].position.y) * ease;
		});
		// Counter breathing motion and pivot pecks about the toe pads.
		for (const foot of feet) {
			foot.rotation.x = flight * 1.15;
			foot.position.y = -1.24 - body.position.y * (1 - flight);
			foot.position.z = 0.23;
			if (mood === 'Pecking') {
				const pitch = body.rotation.x;
				foot.rotation.x = -pitch;
				foot.position.y = (-1.24 - body.position.y) * cos(pitch) + 0.23 * sin(pitch);
				foot.position.z = 0.23 * cos(pitch) + (1.24 + body.position.y) * sin(pitch);
			}
		}
		poseWings(extension, phase, flight, reading);
		if (reading) bookAmount = Math.min(1, bookAmount + dt * 3.6);
		else bookAmount = Math.max(0, bookAmount - dt * 6);
		if (frozen) {
			bookAmount = 0;
			if (reading) bookAmount = 1;
		}
		openBook(bookAmount * bookAmount * (3 - 2 * bookAmount));
		if (reading) {
			let pageTime = elapsed;
			if (pose.engaged) pageTime %= 3.8;
			let u = Math.min(1, Math.max(0, (pageTime - 1.22) / 1.35));
			if (frozen) u = 0.52;
			page(u * u * (3 - 2 * u));
		}
		floor.position.x = root.position.x;
		floor.position.y = root.position.y - 1.94 * zoom;
		floor.scale.x = zoom * 0.9;
		floor.material.opacity = 0.18 * (1 - flight);
		render();
		if (!frozen && (pose.engaged || now < until || mood === 'Carried' || flight > 0.008 || (reading && elapsed < 2.6))) wake();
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
			if (next.mood === 'Carried' && pose.mood !== next.mood) flutterRate = 10 + Math.random() * 7;
			if (next.form !== pose.form) {
				outgoing = pose.form;
				changedAt = performance.now();
			}
			pose = next;
			let duration = 4600;
			if (next.mood === 'Idle') duration = 1650;
			until = performance.now() + duration;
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
			vanes.map?.dispose();
			reflection.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
}

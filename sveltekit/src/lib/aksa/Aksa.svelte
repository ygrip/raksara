<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { searchHop } from './search-hop';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import type { Destination } from './commands';
	import { carryChip, type ChipLift } from './chips';
	import { watchIdle } from './idle';
	import Stage from './Stage.svelte';
	import type { createSounds } from './sounds';
	import { clampPoint, glide, ground, jump, restingWidth, type Point } from './flight';
	import { findPerch, foot, hidingPoint, perchPoint, perchSize, tiltOnLanding, type Perch } from './perches';

	type ThoughtComponent = typeof import('./Thought.svelte').default;
	type SmartSearchComponent = typeof import('./SmartSearch.svelte').default;

	let { nav, openSearch, setTheme, blocked, searching }: {
		setTheme: (mode: 'dark' | 'light') => void;
		nav: Destination[];
		openSearch: (query: string) => void;
		blocked: boolean;
		searching: boolean;
	} = $props();
	let ThoughtComp = $state.raw<ThoughtComponent>();
	let SmartComp = $state.raw<SmartSearchComponent>();
	let smart = $state<{ show: () => void }>();
	let smartPendingShow = false;
	let smartBusy = $state(false);
	let thoughtLoading: Promise<void> | undefined;
	let smartLoading: Promise<void> | undefined;
	function loadThought() {
		if (ThoughtComp || thoughtLoading) return;
		thoughtLoading = import('./Thought.svelte')
			.then((mod) => { ThoughtComp = mod.default; })
			.finally(() => { thoughtLoading = undefined; });
	}
	function openSmart() {
		dismiss();
		if (smart) {
			smart.show();
			return;
		}
		smartPendingShow = true;
		loadSmart();
	}
	function loadSmart() {
		if (!SmartComp && !smartLoading) {
			smartLoading = import('./SmartSearch.svelte')
				.then((mod) => { SmartComp = mod.default; })
				.finally(() => { smartLoading = undefined; });
		}
	}
	$effect(() => {
		if (smart && smartPendingShow) {
			smartPendingShow = false;
			smart.show();
		}
	});
	let owl = $state<HTMLButtonElement>();
	let searchSide = $state(1);
	let searchRim = $state(0);
	const rimStyle = $derived.by(() => {
		if (searchRim) return `${searchRim}px`;
	});
	$effect(() => {
		if (!searching) return;
		const panel = document.querySelector<HTMLElement>('.search-overlay-content');
		if (!panel) return;
		// offsetTop excludes the panel's animated entrance transform.
		const measure = () => { searchRim = panel.offsetTop; };
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(panel);
		window.addEventListener('resize', measure);
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', measure);
		};
	});
	let hop = $state<'arriving' | 'returning' | 'settled'>('settled');
	let atSearch = false;
	let quiet = $state(false);
	let reduced = $state(false);
	let awake = $state(false);
	let ready = $state(false);
	let reveal = $state(false);
	function setReady(value: boolean) {
		ready = value;
		reveal = value && !still;
	}
	$effect(() => { if (still) reveal = false; });
	let flying = $state(false);
	let left = false;
	let positioning = $state(false);
	let keyTimer: ReturnType<typeof setTimeout>;
	let target = $state.raw<Perch>();
	let beat = $state<'rest' | 'hop' | 'peck' | 'sleep' | 'peek'>('rest');
	let tilt: Animation | undefined;
	let lift = $state.raw<ChipLift>();
	let jumps = 0;
	let peekSide = $state(1);
	let followFrame = 0;
	let position = $state<Point>();
	let mood = $state('Idle');
	let reading = $state(false);
	let filtering = $state(false);
	let idleForm = $state('Full');
	let browsing = $derived(searching || filtering || hop !== 'settled');
	let form = $derived.by(() => {
		if (asking || browsing) return 'Full';
		if (reading) return 'Bookmark';
		return idleForm;
	});
	let resting = $derived(browsing || form !== 'Full');
	const angle = 22;
	let landing = $state(false);
	let asking = $state(false);
	let sounds = $state.raw<ReturnType<typeof createSounds>>();
	let glance = $state(0);
	let flightHeading = $state.raw<() => number>();
	let jumpDirection = $state<number>();
	let searchDirection = $state(0);
	let invitation = $state(false);
	let mounted = $state(false);
	let tabIndex = $derived.by(() => {
		if (blocked || inactive || searching) return -1;
		return 0;
	});
	let inactive = $state(false);
	let viewAngle = $derived.by(() => {
		if (hop !== 'settled') return searchDirection * 42;
		if (searching) return -searchSide * 16;
		if (jumpDirection !== undefined) return jumpDirection * 51;
		if (beat === 'peek') return peekSide * 34;
		if (beat === 'peck') return -25;
		if (asking && position) {
			if (position.x + perchSize / 2 > innerWidth / 2) return -18;
			return 18;
		}
		if (still || mood !== 'Idle' || flying) return angle;
		return angle + glance;
	});
	let pose = $derived.by(() => {
		if (positioning && !still) return { mood: 'Carried', form: 'Full' };
		if (!still && hop !== 'settled') return { mood: 'Proud', form };
		if (browsing) return { mood: 'Reading', form };
		if (flying) return { mood: 'Traveling', form: 'Full', heading: flightHeading };
		if (jumpDirection !== undefined) return { mood: 'Jumping', form: 'Full' };
		if (beat === 'peek') return { mood: 'Curious', form };
		if (beat === 'peck') return { mood: 'Pecking', form };
		if (beat === 'sleep') return { mood: 'Sleeping', form };
		if (lift && !still) return { mood: 'Lifting', form: 'Full', lift };
		if (landing) return { mood: 'Proud', form };
		return { mood, form };
	});
	let drag: { id: number; dx: number; dy: number; x: number; y: number } | undefined;
	let moved = false;
	let animation: Animation | undefined;
	let settle: ReturnType<typeof setTimeout>;
	let scrollTimer: ReturnType<typeof setTimeout>;
	let still = $derived(quiet || reduced);

	onMount(() => {
		try {
			const resuming = sessionStorage.getItem('aksa-downloading') === 'true';
			const saved = localStorage.getItem('aksa-smart-search') === 'true' || localStorage.getItem('aksa-local-answers') === 'true';
			if (resuming || saved) loadSmart();
		} catch (error) { console.warn('[Aksa] Cannot check pending transfer', error); }
		const motion = matchMedia('(prefers-reduced-motion: reduce)');
		const sync = () => { reduced = motion.matches; };
		sync();
		motion.addEventListener('change', sync);
		left = /^\/(blog\/post|gallery|doc\/)/.test(location.pathname);
		mounted = true;
		try {
			quiet = localStorage.getItem('aksa-quiet') === 'true';
			if (!quiet && location.pathname === '/' && !sessionStorage.getItem('aksa-intro')) {
				invitation = true;
				sessionStorage.setItem('aksa-intro', 'seen');
			}
		} catch (error) { console.warn('[Aksa] Preferences unavailable', error); }
		const fade = setTimeout(() => {
			if (!document.activeElement?.matches('.invitation')) invitation = false;
		}, 4800);
		// Defer the 3D bundle until the visitor interacts or the initial quiet window settles.
		// Data savers opt in explicitly by tapping Aksa.
		const connection = (navigator as Navigator & { connection?: { saveData: boolean } }).connection;
		let wakeTimer: ReturnType<typeof setTimeout> | undefined;
		const wakeEvents = ['pointerdown', 'pointermove', 'keydown', 'scroll'] as const;
		const clearWake = () => {
			if (wakeTimer !== undefined) {
				clearTimeout(wakeTimer);
				wakeTimer = undefined;
			}
			for (const name of wakeEvents) window.removeEventListener(name, wakeUp, true);
		};
		function wakeUp() {
			clearWake();
			if (document.hidden) return;
			if (!connection?.saveData) awake = true;
			if (!positioning && !flying) travel();
		}
		for (const name of wakeEvents) {
			window.addEventListener(name, wakeUp, { passive: true, capture: true, once: true });
		}
		wakeTimer = setTimeout(wakeUp, 5800);
		return () => {
			clearTimeout(fade);
			clearTimeout(keyTimer);
			clearWake();
			clearTimeout(scrollTimer);
			cancelAnimationFrame(followFrame);
			stopFlight();
			mute();
			motion.removeEventListener('change', sync);
		};
	});
	beforeNavigate(() => { dismiss(); stopFlight(); target = undefined; invitation = false; });
	afterNavigate(({ to }) => {
		left = /^\/(blog\/post|gallery|doc\/)/.test(to?.url.pathname ?? '');
		reposition();
	});
	$effect(() => {
		const node = owl;
		if (!node) return;
		const entering = searching;
		const instant = still || blocked || inactive;
		const returning = atSearch && !entering;
		atSearch = entering;
		if (instant || (!returning && !entering)) {
			hop = 'settled';
			return;
		}
		if (entering) {
			searchSide = 1;
			if (Math.random() < 0.5) searchSide = -1;
			hop = 'arriving';
		} else hop = 'returning';
		const side = untrack(() => searchSide);
		let cancelled = false;
		let motion: Animation | undefined;
		tick().then(() => {
			if (cancelled) return;
			const result = searchHop(node, entering, side, searchRim);
			motion = result.motion;
			searchDirection = result.direction;
			motion.onfinish = () => { hop = 'settled'; };
		});
		return () => {
			cancelled = true;
			if (motion) {
				motion.onfinish = null;
				motion.cancel();
			}
		};
	});
	$effect(() => {
		if (blocked || inactive || searching) dismiss();
		else if (owl && !position) position = ground(owl, left);
		if (blocked || still || inactive || resting) {
			stopFlight();
			if (blocked || inactive || (!searching && hop === 'settled')) target = undefined;
		}
		if (quiet) mute();
	});
	$effect(() => {
		if (!flying) return;
		document.body.classList.add('aksa-flying');
		return () => document.body.classList.remove('aksa-flying');
	});
	function mute() {
		const active = sounds;
		sounds = undefined;
		active?.close().catch(error => console.warn('[Aksa] Audio cleanup failed', error));
	}
	async function toggleSound() {
		if (sounds) return mute();
		try {
			const { createSounds } = await import('./sounds');
			const audio = createSounds();
			sounds = audio;
			await audio.enable();
			audio.play('idle');
		} catch (error) {
			mute();
			console.warn('[Aksa] Audio unavailable', error);
		}
	}
	function toggleQuiet() {
		quiet = !quiet;
		try { localStorage.setItem('aksa-quiet', String(quiet)); }
		catch (error) { console.warn('[Aksa] Could not save motion preference', error); }
	}
	function dismiss() {
		if (!asking) return;
		asking = false;
		if (target) follow();
		mood = 'Idle';
	}
	function ask() {
		if (blocked || inactive) return;
		if (asking) return dismiss();
		if (positioning) {
			clearTimeout(keyTimer);
			positioning = false;
			if (owl) position = ground(owl, left, position?.x);
		}
		invitation = false;
		awake = true;
		loadThought();
		stopFlight();
		mood = 'Listening';
		asking = true;
	}
	$effect(() => {
		const sync = () => {
			inactive = document.hidden;
			reading = document.body.classList.contains('reading-mode');
		};
		const observer = new MutationObserver(sync);
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		document.addEventListener('visibilitychange', sync);
		sync();
		return () => {
			observer.disconnect();
			document.removeEventListener('visibilitychange', sync);
		};
	});
	$effect(() => {
		if (!mounted || inactive || blocked || still || positioning || asking || reading || browsing) return;
		return watchIdle(value => idleForm = value);
	});
	$effect(() => {
		if (smartBusy || !ready || inactive || blocked || still || asking || flying || landing || mood !== 'Idle' || resting) return;
		let timer: ReturnType<typeof setTimeout>;
		let turns = 0;
		function schedule() {
			timer = setTimeout(() => {
				const hovering = matchMedia('(hover: hover)').matches && owl?.matches(':hover');
				if (!drag && !hovering && !owl?.matches(':focus-visible') && !document.activeElement?.matches('input,textarea,select,[contenteditable]')) {
					turns++;
					if (turns % 2) glance = -48 - Math.random() * 24;
					else glance = 6 + Math.random() * 24;
					if (!positioning && (turns === 1 || Math.random() < 0.32)) travel(false, undefined, true, true);
					else if (turns % 5 === 0) sounds?.play('idle');
				}
				schedule();
			}, 4200 + Math.random() * 4200);
		}
		schedule();
		return () => clearTimeout(timer);
	});
	$effect(() => {
		if (!sounds || inactive || blocked || quiet) return;
		if (mood === 'Helpful') sounds.play('answer');
		if (mood !== 'Reading') return;
		const timer = setTimeout(() => sounds?.play('page'), 1220);
		return () => clearTimeout(timer);
	});
	// A layout shift or filtered list can move/remove a perch without a scroll.
	$effect(() => {
		if (!target || flying || lift || browsing || inactive || blocked) return;
		const check = setInterval(follow, 350);
		return () => clearInterval(check);
	});
	function stopFlight() {
		if (beat === 'peek' && target) position = perchPoint(target) ?? position;
		lift?.cancel();
		tilt?.cancel();
		tilt = undefined;
		if (animation) {
			animation.onfinish = null;
			animation.cancel();
		}
		animation = undefined;
		jumpDirection = undefined;
		flightHeading = undefined;
		flying = false;
		landing = false;
		beat = 'rest';
		clearTimeout(settle);
		if (mood === 'Curious' && !asking) mood = 'Idle';
	}
	function land() {
		flightHeading = undefined;
		jumpDirection = undefined;
		flying = false;
		animation = undefined;
		if (!target) {
			beat = 'hop';
			settle = setTimeout(() => beat = 'rest', 560);
			return;
		}
		const contact = perchPoint(target);
		if (!contact) {
			travel();
			return;
		}
		position = contact;
		landing = true;
		beat = 'hop';
		tilt = tiltOnLanding(target);
		settle = setTimeout(() => {
			if (!target || !owl) return;
			if (target.kind === 'tag') {
				jumpTag(owl);
			} else if (target.kind === 'chip') {
				beat = 'rest';
				lift = carryChip(owl, target.node, () => { lift = undefined; });
				settle = setTimeout(() => landing = false, 2100);
			} else if (target.kind === 'heading') {
				beat = 'rest';
				settle = setTimeout(() => landing = false, 1100);
			} else if (target.kind === 'button') {
				beat = 'peck';
				settle = setTimeout(sleep, 1850);
			} else {
				const hiding = hidingPoint(target, owl);
				if (!hiding) {
					beat = 'rest';
					landing = false;
					return;
				}
				// Tuck behind the top edge before switching to a side. Move back
				// only once the side animation has withdrawn behind the card.
				const tuck = [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }];
				animation = owl.animate(tuck, { duration: 240, easing: 'ease-in' });
				animation.onfinish = () => {
					animation = undefined;
					position = hiding.point;
					peekSide = hiding.side;
					beat = 'peek';
					settle = setTimeout(() => {
						beat = 'rest';
						landing = false;
						follow();
						owl?.animate(tuck, { duration: 240, direction: 'reverse', easing: 'ease-in' });
					}, 2900);
				};
			}
		}, 620);
	}
	function jumpTag(button: HTMLButtonElement) {
		beat = 'rest';
		if (jumps <= 0 || !target || button.matches(':focus-visible')) {
			landing = false;
			return;
		}
		const next = findPerch(button, target, true);
		const point = next && perchPoint(next);
		if (!point) {
			landing = false;
			return;
		}
		jumps--;
		const from = button.getBoundingClientRect();
		target = next;
		position = point;
		glance = 0;
		const dx = point.x - from.left;
		if (Math.abs(dx) > 210 || Math.abs(point.y - from.top) > 92) {
			takeOff(button, from, point, false);
			return;
		}
		jumpDirection = Math.sign(dx);
		if (Math.abs(dx) < 4) jumpDirection = 0;
		animation = jump(button, from, point);
		animation.onfinish = land;
	}
	function sleep() {
		beat = 'sleep';
		settle = setTimeout(() => {
			beat = 'rest';
			landing = false;
		}, 5200);
	}
	function travel(loop = false, heading?: HTMLElement, seek = false, roaming = false, release?: Point) {
		if (!owl || blocked || drag || positioning || asking || inactive || resting) return;
		const from = owl.getBoundingClientRect();
		let next: Perch | undefined;
		if (seek && !still && ready) next = findPerch(owl, target, false, release);
		if (heading && !still && ready) {
			const ledge: Perch = { node: heading, kind: 'heading', fromRight: false };
			if (perchPoint(ledge)) next = ledge;
		}
		if (roaming && !next) {
			left = !left;
			loop = true;
		}
		if (next) invitation = false;
		stopFlight();
		target = next;
		if (next?.kind === 'tag') jumps = 2 + Math.floor(Math.random() * 2);
		const destination = (next && perchPoint(next)) ?? ground(owl, left, release?.x);
		position = destination;
		if (still || !ready) return;
		if (!loop && Math.hypot(destination.x - from.x, destination.y - from.y) < 36) {
			if (next || release) land();
			return;
		}
		takeOff(owl, from, destination, loop);
	}
	function takeOff(button: HTMLElement, from: DOMRect, destination: Point, loop: boolean) {
		glance = 0;
		flying = true;
		sounds?.play('flight');
		let landingWidth = restingWidth();
		if (target) landingWidth = perchSize;
		const path = glide(button, from, destination, loop, landingWidth);
		flightHeading = path.heading;
		animation = path.motion;
		animation.onfinish = land;
	}
	function follow() {
		followFrame = 0;
		if (!target || positioning || drag || blocked || inactive || browsing || lift || animation || beat === 'peek') return;
		if (tilt?.playState === 'running' && target.node.isConnected) return;
		const point = perchPoint(target);
		if (!point || (target.kind !== 'heading' && target.node.matches(':focus-within'))) {
			if (asking) {
				target = undefined;
				if (owl) position = ground(owl, left);
			} else travel(false, undefined, true);
			return;
		}
		if (point.x !== position?.x || point.y !== position?.y) position = point;
	}
	function reposition() {
		clearTimeout(scrollTimer);
		if (lift || beat === 'peek') stopFlight();
		if (target && !followFrame) followFrame = requestAnimationFrame(follow);
		scrollTimer = setTimeout(() => {
			if (!positioning && !flying && !target && !asking && !inactive) travel(false, undefined, scrollY > 80);
		}, 230);
	}
	function react(event: PointerEvent) {
		if (event.pointerType !== 'mouse' || resting || still || flying || landing || asking || mood !== 'Idle') return;
		awake = true;
		mood = 'Curious';
		clearTimeout(settle);
		settle = setTimeout(() => mood = 'Idle', 1400);
	}
	function start(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
		if (!event.isPrimary || event.button !== 0) return;
		const rect = event.currentTarget.getBoundingClientRect();
		stopFlight();
		if (target) follow();
		drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, x: event.clientX, y: event.clientY };
		moved = false;
		event.currentTarget.setPointerCapture(event.pointerId);
	}
	function place(x: number, y: number) {
		if (!owl) return;
		stopFlight();
		dismiss();
		invitation = false;
		target = undefined;
		positioning = true;
		clearTimeout(keyTimer);
		position = clampPoint(owl, x, y);
	}
	function move(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		if (!moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
		moved = true;
		place(event.clientX - drag.dx, event.clientY - drag.dy);
	}
	function settlePosition() {
		clearTimeout(keyTimer);
		if (!positioning) return;
		positioning = false;
		if (resting || asking || blocked || inactive) {
			if (owl) position = ground(owl, left, position?.x);
			return;
		}
		travel(false, undefined, true, false, position);
	}
	function key(event: KeyboardEvent & { currentTarget: HTMLButtonElement }) {
		const steps: Record<string, number[]> = { ArrowLeft: [-32, 0], ArrowRight: [32, 0], ArrowUp: [0, -32], ArrowDown: [0, 32] };
		const delta = steps[event.key];
		if (!delta) return;
		event.preventDefault();
		const rect = event.currentTarget.getBoundingClientRect();
		place(rect.left + delta[0], rect.top + delta[1]);
		keyTimer = setTimeout(settlePosition, 420);
	}
</script>

<svelte:window onfocusin={event => {
		filtering = event.target instanceof HTMLInputElement && event.target.type === 'search' && !event.target.closest('.thought');
		if (target?.node.matches(':focus-within')) follow();
	}} onfocusout={() => filtering = false}
	onscroll={() => { invitation = false; reposition(); }} onresize={() => {
	stopFlight();
	if (owl && position) position = clampPoint(owl, position.x, position.y);
	reposition();
}} />
{#if mounted}
	<button bind:this={owl} class="aksa-launch" data-perch={target?.kind} data-form={pose.form} data-mood={pose.mood} class:searching class:returning={hop === 'returning'} style:--search-side={searchSide} style:--rim={rimStyle} class:bookmark={form === 'Bookmark'} class:blocked class:flying class:perched={!!target && !searching} class:grounded={!target && !positioning && !searching && form === 'Full'} class:sleeping={beat === 'sleep'} class:peeking={beat === 'peek'} class:peek-right={peekSide === 1} style:--side={peekSide} style:--foot={`${foot}px`} style:--perch-size={`${perchSize}px`} tabindex={tabIndex} aria-hidden={blocked || inactive || searching}
		aria-label="Ask Aksa" aria-expanded={asking} title="Ask Aksa · drag or use arrow keys to move"
		style:left={position && `${position.x}px`} style:top={position && `${position.y}px`}
		onpointerenter={(event) => { loadThought(); react(event); }} onfocus={() => { loadThought(); if (beat === 'peek') stopFlight(); }} onpointerdown={start} onpointermove={move} onlostpointercapture={() => { drag = undefined; settlePosition(); }}
		onkeydown={key} onclick={event => { if (!moved || event.detail === 0) ask(); }}>
		<svg class="portrait" class:revealed={ready} class:morph={reveal} aria-hidden="true" viewBox="0 0 64 64">
			<defs><linearGradient id="aksa-plume" x2=".3" y2="1"><stop stop-color="white"/><stop offset=".32" stop-color="var(--accent)"/><stop offset="1" stop-color="#102339"/></linearGradient></defs>
			<path d="M25 44V62L32 57L39 62V44" fill="url(#aksa-plume)" stroke="#ffda8d"/>
			<ellipse cx="32" cy="38" rx="21" ry="19" fill="url(#aksa-plume)" stroke="#ffda8d"/>
			<path d="M32 49Q19 47 26 42Q33 42 32 49Q31 42 38 42Q45 47 32 49L32 54" fill="none" stroke="#ffda8d"/>
			<ellipse cx="32" cy="22" rx="25" ry="20" fill="url(#aksa-plume)" stroke="#ffda8d"/>
			<path d="M32 16C12 -2 0 33 32 40C64 33 52 -2 32 16" fill="#fff0d2"/>
			{#each [22,42] as x}<circle cx={x} cy="24" r="7" fill="#101829" stroke="#ffae18" stroke-width="3"/><circle cx={x-2} cy="21" r="2" fill="white"/>{/each}
			<path d="M32 24Q23 8 3 2Q9 16 32 24Q55 16 61 2Q41 8 32 24" fill="#112f45" stroke="#ffda8d"/>
			<path d="M28 28Q32 23 36 28L32 38Z" fill="#112f45"/>
		</svg>
		{#if awake}
			<span class="actor" class:hop={beat === 'hop'} class:peck={beat === 'peck'}>
				<Stage perched={searching || (!!target && !flying && beat !== 'peek' && !positioning)} {setReady} {ready} {reveal} engaged={asking && !inactive && !blocked} {...pose} angle={viewAngle} {still} />
			</span>
		{/if}
		{#if beat === 'sleep'}<span class="snore" aria-hidden="true">z ᶻ</span>{/if}
		{#if beat === 'peck'}
			<svg class="crack" viewBox="0 0 56 36" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
				<path class="fracture" pathLength="1" d="M26 9l-3 7 5 3-7 6 1 7M25 11l10 4 3 6 11 3M24 13l-9 2-4 5-8-2"/>
				<path class="fissure" pathLength="1" d="M27 19l7 6-1 4m5-8 4-5 6-1M15 15l-4-4m10 14-6 2"/>
				<path class="glint" d="M26 1v15m-8-7h16m-12-4 8 8m0-8-8 8"/>
				<circle class="glint" cx="26" cy="9" r="3"/>
			</svg>
		{/if}
	</button>
	{#if owl && SmartComp}
		<SmartComp bind:this={smart} {owl} {position} hidden={blocked || inactive || flying || browsing || asking || positioning} onStatusChange={(active) => (smartBusy = active)} />
	{/if}
	{#if owl && !blocked && !inactive && !flying && !searching}
		{#if asking && ThoughtComp}
			<ThoughtComp {owl} {nav} {setTheme} {dismiss} {openSearch} smarter={openSmart} guide={node => travel(false, node)}
				bind:mood {quiet} {toggleQuiet} sound={!!sounds} {toggleSound} />
		{:else if invitation && !smartBusy && !resting && position && position.x > 210}
			<button class="invitation" onclick={ask} onblur={() => invitation = false} style:left={`${position.x}px`} style:top={`${position.y}px`}>Can I help you find something?</button>
		{/if}
	{/if}
{/if}
<style>
	.aksa-launch { position:fixed; z-index:90; width:clamp(96px,9vw,126px); aspect-ratio:1; right:5px; bottom:12px; touch-action:none; cursor:pointer; border:0; border-radius:50%; background:transparent; padding:0; filter:drop-shadow(0 5px 6px #10111d45); }
	.aksa-launch:active {cursor:grabbing}
	.invitation {position:fixed;z-index:91;transform:translate(-100%,32%);min-height:44px;padding:8px 15px;border:1px solid var(--accent-border);color:var(--text-primary);background:var(--bg-primary);backdrop-filter:blur(14px);border-radius:18px 18px 4px 18px;box-shadow:var(--card-shadow);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap}

	@media(prefers-reduced-motion:no-preference) {
		.invitation {animation:invite 4.8s both;transform-origin:right bottom}
		.invitation:is(:hover,:focus-visible){animation:none}
		@keyframes invite {0%,6%,100%{opacity:0}12%,92%{opacity:1}}
	}
	.aksa-launch.flying { pointer-events:none; transform-origin:50% 79%; }
	.aksa-launch.flying:is(.perched,.grounded) {transform-origin:50% 100%}
	.aksa-launch:focus-visible { outline:3px solid var(--accent-hover); outline-offset:2px; }
	.actor {position:absolute;inset:0;pointer-events:none;transform-origin:50% 79%}
	.perched {width:var(--perch-size);height:var(--foot);border-radius:14px}
	.perched .actor {height:var(--perch-size)}
	:is(.perched, .searching):not(.flying,.peeking) .portrait {clip-path:inset(0 0 17% 0)}
	.perched[data-mood="Jumping"] {transform-origin:50% 100%}
	.grounded {--ground-size:clamp(96px,9vw,126px);top:auto!important;bottom:0;height:calc(var(--ground-size) * .79);border-radius:16px}
	.grounded .actor {height:var(--ground-size)}
	.grounded .portrait {top:19%;height:89%}
	.grounded.returning {transform-origin:50% 100%}
	.hop {animation:hop 560ms ease-out}
	.peck {animation:peck 760ms ease-in-out}
	/* The clip keeps the card and its controls above the hidden half interactive. */
	.peeking {border-radius:0;filter:none;clip-path:inset(0 35% 0 0)}
	.peeking.peek-right {clip-path:inset(0 0 0 35%)}
	.peeking .actor {animation:peek 2900ms cubic-bezier(.32,0,.2,1) both}
	@keyframes peek {
		0%,100% {transform:translateX(calc(-70% * var(--side)))}
		25%,70% {transform:translateX(calc(18% * var(--side))) rotate(calc(10deg * var(--side)))}
		85% {transform:translateX(calc(-10% * var(--side)))}
	}
	.crack {position:absolute;top:calc(100% - 9px);left:5px;width:56px;pointer-events:none;stroke:#fff4d3;filter:drop-shadow(0 1px 1px #361e0b)}
	.fracture,.fissure {stroke-dasharray:1;animation:fracture 1400ms 395ms both}
	.fracture {stroke-width:1.35px}
	.fissure {stroke-width:.75px;animation-delay:470ms;animation-duration:1200ms}
	.glint {stroke:var(--hg-brass);fill:#fff6cd;transform-origin:26px 9px;animation:glint 440ms 350ms both}
	.snore {position:absolute;right:-8px;top:-6px;pointer-events:none;font:bold 16px Georgia;color:var(--text-primary);animation:doze 2.5s ease-in-out 2}
	.sleeping .actor {animation:breathe 2.5s ease-in-out 2}
	@keyframes hop {0%,100%{transform:scale(1)}22%{transform:scale(1.035,.91)}60%{transform:scale(.99,1.025)}}
	@keyframes peck {0%,100%{transform:none}28%{transform:scaleY(1.03)}52%,60%{transform:scaleY(.74)}}
	@keyframes fracture {
		0%,100% {stroke-dashoffset:1;opacity:0}
		14%,64% {stroke-dashoffset:0;opacity:1}
		80% {stroke:var(--hg-brass)}
	}
	@keyframes glint {0%,100%{transform:scale(.2);opacity:0}30%{transform:scale(1.3);opacity:1}}
	@keyframes doze {0%,100%{opacity:0}45%{opacity:1}90%{transform:translate(4px,-12px)}}
	@keyframes breathe {50%{transform:scaleY(.92)}}
	@media(prefers-reduced-motion:reduce){.aksa-launch .actor,.snore,.crack *{animation:none}}
	.portrait {position:absolute;inset:15%;width:70%;height:70%;pointer-events:none;transform-origin:50% 38%}
	.portrait.revealed {visibility:hidden}
	@media(prefers-reduced-motion:no-preference) {
		.portrait.morph {animation:unfold 420ms cubic-bezier(.32,0,.27,1)}
	}
	@keyframes unfold {
		0% {visibility:visible;opacity:1;transform:scale(1)}
		32% {opacity:1;transform:scale(.94,.9)}
		100% {visibility:visible;opacity:0;transform:scale(1.02,1.08)}
	}
	.aksa-launch.bookmark {left:auto!important;right:0;top:27vh!important;width:clamp(48px,6vw,76px)}
	.aksa-launch.searching:not(.blocked),.aksa-launch.returning:not(.blocked) {
		opacity:1;pointer-events:none;z-index:10000;transform-origin:50% 79%;
	}
	.aksa-launch.searching:not(.blocked) {
		--size:min(104px,var(--rim,12vh));
		left:calc(50% + var(--search-side) * min(24vw,165px) - var(--size) / 2)!important;
		top:calc(var(--rim,12vh) - var(--size) * .79)!important;
		width:var(--size);
	}
	.perched.returning{transform-origin:50% 100%}
	:is(.perched,.grounded):not(.flying,.peeking,.returning)::after {
		content:'';position:absolute;bottom:-2px;left:29%;width:42%;height:4px;pointer-events:none;
		background:radial-gradient(ellipse,#26180959,transparent 72%);
	}
	.aksa-launch.blocked, :global(body:has([aria-modal=true],dialog[open])) .aksa-launch { opacity:0;pointer-events:none; }
	@media print { .invitation,.aksa-launch {display:none} }
</style>

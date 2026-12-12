<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import type { Destination } from './commands';

	let { nav, openSearch, blocked }: {
		nav: Destination[];
		openSearch: (query: string) => void;
		blocked: boolean;
	} = $props();
	let Panel = $state<typeof import('./Panel.svelte').default>();
	let panel = $state<{ show: () => void; close: () => void }>();
	let hidden = $state(false);
	let loading = $state(false);
	let failed = $state(false);
	let left = $state(false);
	let tabIndex = $derived.by(() => {
		if (blocked) return -1;
		return 0;
	});
	let position = $state<{ x: number; y: number }>();
	let drag: { id: number; dx: number; dy: number; x: number; y: number } | undefined;
	let moved = false;
	let generation = 0;

	onMount(() => {
		try {
			hidden = localStorage.getItem('aksa-hidden') === 'yes';
		} catch (error) { console.warn('[Aksa] Preferences unavailable', error); }
		return () => { generation++; };
	});
	beforeNavigate(() => { generation++; panel?.close(); });
	afterNavigate(({ to }) => {
		// Leave the right-hand reading tools and gallery controls unobstructed.
		left = /^\/(blog\/post|gallery|doc\/)/.test(to?.url.pathname ?? '');
	});
	function setHidden(value: boolean) {
		hidden = value;
		try {
			if (value) localStorage.setItem('aksa-hidden', 'yes');
			else localStorage.removeItem('aksa-hidden');
		} catch (error) { console.warn('[Aksa] Cannot remember preference', error); }
	}
	export async function open() {
		if (loading) return;
		const current = ++generation;
		loading = true;
		failed = false;
		try {
			Panel ??= (await import('./Panel.svelte')).default;
			await tick();
			if (current === generation && !blocked) panel?.show();
		} catch (error) {
			console.error('[Aksa] Could not open guide', error);
			failed = true;
		} finally { loading = false; }
	}
	function start(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
		if (!event.isPrimary || event.button !== 0) return;
		const rect = event.currentTarget.getBoundingClientRect();
		drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, x: event.clientX, y: event.clientY };
		moved = false;
		event.currentTarget.setPointerCapture(event.pointerId);
	}
	function place(x: number, y: number) {
		position = { x: Math.max(6, Math.min(innerWidth - 70, x)), y: Math.max(65, Math.min(innerHeight - 80, y)) };
	}
	function move(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		if (!moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
		moved = true;
		place(event.clientX - drag.dx, event.clientY - drag.dy);
	}
	function key(event: KeyboardEvent & { currentTarget: HTMLButtonElement }) {
		const steps: Record<string, number[]> = { ArrowLeft: [-32, 0], ArrowRight: [32, 0], ArrowUp: [0, -32], ArrowDown: [0, 32] };
		const delta = steps[event.key];
		if (!delta) return;
		event.preventDefault();
		const rect = event.currentTarget.getBoundingClientRect();
		place(rect.left + delta[0], rect.top + delta[1]);
	}
</script>
<svelte:window onresize={() => { if (position) place(position.x, position.y); }} />
{#if !hidden}
	<button class="aksa-launch" class:left class:blocked tabindex={tabIndex} aria-label="Ask Aksa" title="Ask Aksa · drag or use arrow keys to move" aria-haspopup="dialog" aria-busy={loading}
		style:left={position && `${position.x}px`} style:top={position && `${position.y}px`}
		onpointerdown={start} onpointermove={move} onlostpointercapture={() => drag = undefined} onkeydown={key}
		onclick={event => { if (!moved || event.detail === 0) void open(); }}>
		<svg aria-hidden="true" viewBox="0 0 64 64">
			<defs><linearGradient id="aksa-plume" x2=".3" y2="1"><stop stop-color="white"/><stop offset=".32" stop-color="var(--accent)"/><stop offset="1" stop-color="#102339"/></linearGradient></defs>
			<path d="M25 44V62L32 57L39 62V44" fill="url(#aksa-plume)" stroke="#ffda8d"/>
			<ellipse cx="32" cy="38" rx="21" ry="19" fill="url(#aksa-plume)" stroke="#ffda8d"/>
			<path d="M32 49Q19 47 26 42Q33 42 32 49Q31 42 38 42Q45 47 32 49L32 54" fill="none" stroke="#ffda8d"/>
			<ellipse cx="32" cy="22" rx="25" ry="20" fill="url(#aksa-plume)" stroke="#ffda8d"/>
			<path d="M32 16C12 -2 0 33 32 40C64 33 52 -2 32 16" fill="#fff0d2"/>
			{#each [22,42] as x}<circle cx={x} cy="24" r="8" fill="#101829" stroke="var(--accent)"/><circle cx={x-2} cy="21" r="2" fill="white"/>{/each}
			<path d="M28 28Q32 24 36 28L32 33Z" fill="#dd831b"/>
		</svg>
		{#if failed}<span role="alert">Retry Aksa</span>{:else if loading}<span>Opening…</span>{/if}
	</button>
{/if}
{#if Panel}
	<Panel bind:this={panel} {nav} {openSearch} {hidden} {setHidden} resetPosition={() => { position = undefined; left = !left; }} />
{/if}
<style>
	.aksa-launch { position: fixed; z-index: 90; width: 64px; height: 64px; right: max(18px,env(safe-area-inset-right)); bottom: max(24px,env(safe-area-inset-bottom)); touch-action: none; cursor: grab; border: 0; border-radius: 50%; background: transparent; padding: 1px; filter: drop-shadow(0 4px 5px #10111d47); }
	.aksa-launch.left { left: 18px; }
	.aksa-launch:focus-visible { outline: 3px solid var(--accent-hover); outline-offset: 3px; }
	.aksa-launch svg { width:100%; height:100%; pointer-events:none; }
	.aksa-launch span { position:absolute; bottom:100%; right:0; color:white; background:#152433; border-radius:10px; padding:4px; }
	:global(body.reading-mode) .aksa-launch { display:none; }
	.aksa-launch.blocked, :global(body:has([aria-modal=true],dialog[open])) .aksa-launch { opacity:0; pointer-events:none; }
	@media(min-width: 1024px){ .aksa-launch.left {left: calc(var(--sidebar-width, 260px) + 12px)} }
	@media(max-width: 1023px){ .aksa-launch {width:54px;height:54px; bottom:calc(22px + env(safe-area-inset-bottom));} }
	@media print { .aksa-launch {display:none} }
</style>
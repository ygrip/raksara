<script lang="ts">
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import Stage from './Stage.svelte';
	import LocalSummary from './LocalSummary.svelte';
	import { command, localDestinations, reveal, sections, type Destination, type Section } from './commands';

	let { nav, openSearch, hidden, setHidden, resetPosition }: {
		nav: Destination[]; openSearch: (query: string) => void; hidden: boolean;
		setHidden: (value: boolean) => void; resetPosition: () => void;
	} = $props();
	let dialog: HTMLDialogElement;
	let input = $state<HTMLInputElement>();
	let visible = $state(false);
	let query = $state('');
	let tab = $state('Guide');
	let mood = $state('Idle');
	let form = $state('Full');
	let angle = $state(22);
	let quiet = $state(false);
	let scene = $state('');
	let headings = $state.raw<Section[]>([]);
	let links = $derived(localDestinations(nav));
	let timer: ReturnType<typeof setTimeout>;
	$effect(() => {
		if (!visible) return;
		document.body.classList.add('aksa-open');
		return () => {
			document.body.classList.remove('aksa-open');
			clearTimeout(timer);
		};
	});
	const expressions = ['Idle','Curious','Sleepy','Sleeping','Awake','Thinking','Listening','Confused','Playful','Excited','Surprised','Embarrassed','Helpful','Proud','Reading','Traveling','Spread'];
	const forms = ['Full','Mini','60px','Orb','Bookmark','Droplet','Guide','Bubble'];
	const scenes: Record<string,string> = { 'Ripple':'Playful', 'Mend glass':'Embarrassed', 'Tumble':'Surprised', 'Peek':'Curious' };

	export async function show() {
		if (dialog.open) return;
		try { quiet = localStorage.getItem('aksa-quiet') === 'true'; }
		catch (error) { console.warn('[Aksa] Could not read motion preference', error); }
		headings = sections();
		query = '';
		select('Guide');
		visible = true;
		await tick();
		if (!visible || !dialog.isConnected) return;
		dialog.showModal();
		dialog.scrollTop = 0;
		if (!matchMedia('(pointer: coarse)').matches) input?.focus({ preventScroll: true });
	}
	export function close() {
		clearTimeout(timer);
		visible = false;
		dialog.close();
	}
	function select(next: string) {
		clearTimeout(timer);
		tab = next;
		scene = '';
		form = 'Full';
		mood = 'Idle';
		if (next === 'Summary') mood = 'Reading';
		if (next === 'Explore') form = 'Guide';
		if (next === 'Play') mood = 'Playful';
	}
	async function jump(node: HTMLElement) {
		close();
		await tick();
		reveal(node);
	}
	function submit() {
		const action = command(query, links, headings);
		switch (action.type) {
			case 'summary': select('Summary'); break;
			case 'page': close(); void goto(action.href); break;
			case 'heading': void jump(action.node); break;
			case 'search': close(); openSearch(action.query); break;
		}
	}
	async function play(name: string) {
		clearTimeout(timer);
		scene = '';
		await tick();
		form = 'Full';
		mood = scenes[name];
		scene = name;
		timer = setTimeout(() => { scene = ''; mood = 'Proud'; }, 2550);
	}
	function toggleQuiet() {
		quiet = !quiet;
		try { localStorage.setItem('aksa-quiet', String(quiet)); }
		catch (error) { console.warn('[Aksa] Could not save motion preference', error); }
	}
</script>

<dialog bind:this={dialog} aria-labelledby="aksa-title" oncancel={close}>
	{#if visible}
		<header><h2 id="aksa-title">Ask Aksa</h2><button onclick={close} aria-label="Close Aksa">Close</button></header>
		<Stage {mood} {form} {angle} still={quiet} {scene} />
		<nav aria-label="Aksa tools">
			{#each ['Guide', 'Explore', 'Summary', 'Play'] as name}
				<button aria-pressed={tab === name} onclick={() => select(name)}>{name}</button>
			{/each}
		</nav>
		{#if tab === 'Guide'}
			<form onsubmit={event => {event.preventDefault();submit();}}>
				<label for="aksa-input">Open a page, find a section or search</label>
				<div class="row"><input id="aksa-input" bind:this={input} bind:value={query} placeholder="Try “Open portfolio”" autocomplete="off" oninput={() => mood = 'Listening'}/><button type="submit">Go</button></div>
			</form>
			<div class="row"><button onclick={() => { close(); openSearch(''); }}>Search site</button><button onclick={() => select('Summary')}>Summarize this page</button></div>
			<p>Try “highlight” followed by a heading, or type a topic. Search and navigation don’t need AI.</p>
		{:else if tab === 'Explore'}
			<h3>Pages</h3><div class="row">{#each links as link}<a href={link.href} onclick={close}>{link.label}</a>{/each}</div>
			{#if headings.length}
				<h3>On this page</h3>
				{#each headings as item}<button class="heading" onclick={() => jump(item.node)}>{item.label}</button>{/each}
			{/if}
		{:else if tab === 'Summary'}
			<LocalSummary {headings} {jump} onMood={value => mood = value} />
		{:else}
			<div class="row">
				<label>Expression<select bind:value={mood} onchange={() => {clearTimeout(timer); form='Full'; scene='';}}>{#each expressions as value}<option>{value}</option>{/each}</select></label>
				<label>Form<select bind:value={form} onchange={() => {clearTimeout(timer);scene = '';}}>{#each forms as value}<option>{value}</option>{/each}</select></label>
			</div>
			<label>Turn Aksa · {angle}°<input type="range" min="-180" max="180" bind:value={angle}/></label>
			<div class="row">{#each Object.keys(scenes) as name}<button onclick={() => play(name)}>{name}</button>{/each}</div>
		{/if}
		<details><summary>Companion settings</summary>
			<div class="row"><button aria-pressed={quiet} onclick={toggleQuiet}>Quiet mode</button><button onclick={() => {resetPosition();close();}}>Switch side</button>
			<button onclick={() => {setHidden(!hidden);close();}}>{#if hidden}Show Aksa{:else}Hide Aksa{/if}</button></div>
			<p>Drag the owl or use arrow keys to move it. Reopen from “Ask Aksa” in navigation.</p>
		</details>
	{/if}
</dialog>
<style>
	:global(body:has(dialog[open][aria-labelledby="aksa-title"])) {overflow:hidden}
	:global(#content .aksa-target) {outline:3px solid var(--accent-hover);outline-offset:5px;background:var(--accent-subtle);border-radius:6px}
	dialog {--aksa-surface:#131923; margin:auto;box-sizing:border-box;max-width:min(460px,94vw);width:100%;max-height:90dvh;padding:18px;color:var(--text-primary);background:linear-gradient(var(--accent-subtle),transparent 35%),var(--aksa-surface);border:1px solid var(--accent-hover);border-radius:25px;overscroll-behavior:contain;box-shadow:0 15px 60px #0005}
	:global([data-theme='light']) dialog{--aksa-surface:#fffdf8}
	dialog::backdrop{background:#08101b99}
	header,.row,nav{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:9px 0}
	header{justify-content:space-between;margin:0 0 10px;position:sticky;top:-18px;z-index:2;background:var(--aksa-surface)}
	h2{font:600 2rem/1 'Raksara Cormorant',Georgia,serif;margin:0}h3{font-weight:650;margin:12px 0 6px}
	dialog :global(button),a,input,select{color:inherit;font:inherit;font-size:14px;line-height:1.35;min-height:44px;border-radius:14px;border:1px solid color-mix(in srgb,currentColor 48%,transparent);padding:9px 11px;background:var(--bg-hover);overflow-wrap:anywhere;cursor:pointer}
	dialog :global(button:disabled){opacity:.6;cursor:default}
	dialog :global(:focus-visible){outline:3px solid var(--accent-hover);outline-offset:2px}
	a{display:inline-flex;align-items:center;text-decoration:none}nav button{flex:1;padding:7px}
	button[aria-pressed=true],dialog :global(button:hover),a:hover{background:var(--accent-subtle);box-shadow:inset 0 0 0 1px var(--accent-hover);border-color:var(--accent-hover)}
	.heading{display:block;width:100%;text-align:left;margin:6px 0}
	label{font-size:14px;flex:1}select,input{display:block;width:100%;min-width:0;background:var(--aksa-surface);margin-top:5px}input{flex:1;cursor:text;margin:0}input[type=range]{cursor:pointer;accent-color:var(--accent)}
	dialog :global(p),details{font-size:14px;line-height:1.55;margin:10px 0 0}summary{padding:12px 0;cursor:pointer;min-height:44px}
	@media(max-width:640px){dialog{max-width:none;margin:auto 0 0;max-height:93dvh;padding:14px 14px max(14px,env(safe-area-inset-bottom));border-radius:24px 24px 0 0}input{font-size:16px}header{top:-14px}}
</style>
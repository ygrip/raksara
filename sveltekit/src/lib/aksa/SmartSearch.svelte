<script lang="ts">
	import { onMount } from 'svelte';
	import { semantic, removeSemantic } from './semantic.svelte';
	import { chooseLevel, localAnswers, removeAnswers, restoreLevel } from './capability.svelte';
	let { owl, position, hidden, onStatusChange }: {
		owl: HTMLButtonElement; position?: { x: number; y: number }; hidden: boolean;
		onStatusChange?: (active: boolean) => void;
	} = $props();
	let panel: HTMLDialogElement;
	let badge = $state<HTMLButtonElement>();
	let opened = $state(false);

	let initialized = $state(false);
	const downloading = $derived(semantic.loading || localAnswers.loading);
	const progress = $derived.by(() => {
		if (localAnswers.loading && semantic.loading) return Math.floor((localAnswers.progress + semantic.progress) / 2);
		if (localAnswers.loading) return localAnswers.progress;
		return semantic.progress;
	});
	const notice = $derived.by(() => {
		if (downloading) return '';
		if (semantic.ready && localAnswers.enabled && (localAnswers.notice || semantic.notice)) return 'Combined answers are ready.';
		return localAnswers.notice || semantic.notice;
	});
	onMount(() => { void restoreLevel().then(() => { initialized = true; }); });
	$effect(() => { onStatusChange?.(downloading || Boolean(notice)); });

	export function show() {
		dismissNotice();
		opened = true;
		panel.showModal();
	}
	function close() {
		panel.close();
	}
	function dismissNotice() {
		semantic.notice = '';
		localAnswers.notice = '';
	}
	function enable(level: 'search' | 'answers' | 'combined') {
		chooseLevel(level);
		close();
	}
	$effect(() => {
		if (!notice) return;
		const dismiss = dismissNotice;
		const timer = setTimeout(dismiss, 5000);
		owl.addEventListener('pointerdown', dismiss);
		owl.addEventListener('keydown', dismiss);
		owl.addEventListener('click', dismiss);
		return () => {
			clearTimeout(timer);
			owl.removeEventListener('pointerdown', dismiss);
			owl.removeEventListener('keydown', dismiss);
			owl.removeEventListener('click', dismiss);
		};
	});
	$effect(() => {
		const node = badge;
		if (!node) return;
		// Re-anchor after keyboard movement, perching and viewport changes.
		void position;
		function align() {
			if (!node) return;
			const rect = owl.getBoundingClientRect();
			const left = rect.left + (rect.width - node.offsetWidth) / 2;
			node.style.left = `${Math.max(6, Math.min(innerWidth - node.offsetWidth - 6, left))}px`;
			let top = rect.top - node.offsetHeight + 6;
			if (top < 4) top = rect.bottom - 6;
			node.style.top = `${top}px`;
		}
		const observer = new ResizeObserver(align);
		observer.observe(owl);
		observer.observe(node);
		window.addEventListener('resize', align);
		align();
		return () => { observer.disconnect(); window.removeEventListener('resize', align); };
	});
</script>

<dialog bind:this={panel} aria-labelledby="smart-heading" onclose={() => { opened = false; owl.focus({ preventScroll: true }); }}>
	<div class="heading">
		<h2 id="smart-heading">Smarter search</h2>
		<button onclick={close} aria-label="Close smarter search">
			<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
		</button>
	</div>
	<p>Choose one level. Questions stay on this device. Switching keeps saved models. Downloads come from Hugging Face.</p>
	{#if semantic.loading || localAnswers.loading}
		{#if localAnswers.loading}
			<p>{localAnswers.status} · {localAnswers.progress}%</p>
			<progress aria-label="Answer setup" value={localAnswers.progress} max="100"></progress>
			<button class="remove" onclick={removeAnswers}>Cancel and delete Qwen3</button>
		{/if}
		{#if semantic.loading}
			<div class="meter"><span>{semantic.status}</span><strong>≈ {semantic.progress}%</strong></div>
			<progress aria-label="Search setup" value={semantic.progress} max="100"></progress>
			<button class="remove" onclick={removeSemantic}>Cancel and delete MiniLM</button>
		{/if}
		<p>You can browse while this downloads. Tap the progress above Aksa to return.</p>
		<button class="primary" onclick={close}>Continue in background</button>
	{:else}
		<fieldset disabled={!initialized || semantic.removing || localAnswers.removing}>
			<legend>Answer capability</legend>
			<div class="details">
				<strong>Basic · 0 MB</strong>
				<p>Keyword search, commands and published excerpts.</p>
				<button class="primary" aria-pressed={!semantic.enabled && !localAnswers.enabled} onclick={() => chooseLevel('basic')}>Use basic</button>
			</div>
			<div class="details">
				<strong>Related search · ~163 MB</strong>
				<p>MiniLM finds similar passages across languages, even with different wording.</p>
				<button class="primary" aria-pressed={semantic.enabled && !localAnswers.enabled} onclick={() => enable('search')}>
					{#if semantic.installed}Use saved MiniLM{:else}Enable smarter search · download{/if}
				</button>
				{#if semantic.installed || semantic.status}<button class="remove" onclick={removeSemantic}>Delete search model</button>{/if}
			</div>
			<div class="details">
				<strong>Local answers · ~448 MB</strong>
				<p>Qwen3 0.6B writes answers from retrieved excerpts. No MiniLM required. Slower on phones; check the sources for mistakes.</p>
				<button class="primary" aria-pressed={localAnswers.enabled && !semantic.enabled} onclick={() => enable('answers')}>
					{#if localAnswers.installed}Use saved Qwen3
					{:else if localAnswers.partial && localAnswers.progress}Resume Qwen3 · {localAnswers.progress}% saved
					{:else}Download Qwen3 and enable{/if}
				</button>
				{#if localAnswers.installed || localAnswers.partial}<button class="remove" onclick={removeAnswers}>Delete answer model</button>{/if}
			</div>
			<div class="details">
				<strong>Combined · ~576 MB total</strong>
				<p>MiniLM finds passages across languages. Qwen3 uses them to answer. Preparation takes longer and uses more memory. Check the sources.</p>
				<button class="primary" aria-pressed={localAnswers.enabled && semantic.enabled} onclick={() => enable('combined')}>
					{#if semantic.installed && localAnswers.installed}Use both saved models
					{:else if semantic.installed}Add Qwen3 · ~413 MB
					{:else if localAnswers.installed}Add MiniLM · ~128 MB
					{:else}Download both and enable{/if}
				</button>
			</div>
		</fieldset>
		<p>First-use estimates include the shared runtime from this site.</p>
		<div role="status">{localAnswers.status || semantic.status}</div>
	{/if}
</dialog>
{#if !hidden && !opened && (downloading || notice)}
	<button class="badge" class:downloading bind:this={badge} onclick={show} aria-haspopup="dialog">
		{#if downloading}
			<span class="gem" aria-hidden="true"></span>
			{#if localAnswers.loading && semantic.loading}Both{:else if localAnswers.loading}Qwen3{:else if semantic.progress >= 60}Indexing{:else}MiniLM{/if}
			<progress aria-label="Model download" max="100" value={progress}></progress>
			<span class="percent">{progress}%</span>
		{:else}
			<span role="status">{notice}</span>
		{/if}
	</button>
{/if}

<style>
	dialog,.badge {
		--fill:linear-gradient(100deg,var(--accent),color-mix(in oklab,var(--hg-accent-text) 76%,var(--hg-brass)));
		background:linear-gradient(125deg,var(--accent-subtle),transparent 68%),var(--hg-paper);
		color:var(--text-primary);border:1px solid var(--hg-rule);
		box-shadow:var(--card-shadow),inset 0 0 0 3px var(--hg-paper),inset 0 0 0 4px var(--hg-rule);
		font:inherit;border-radius:22px
	}
	dialog {
		position:fixed;margin:auto;padding:clamp(18px,5vw,28px);
		width:min(412px,calc(100vw - 24px));max-height:90dvh;overflow:auto;
		font-size:15px;line-height:1.55
	}
	dialog::backdrop{background:var(--hg-scrim);backdrop-filter:blur(8px)}
	.heading,.meter,.badge{display:flex;align-items:center;justify-content:space-between;gap:8px}
	.heading{padding-bottom:16px;position:relative}
	.heading::before,.heading::after{content:'';position:absolute;left:50%;pointer-events:none}
	.heading::before{
		bottom:4px;width:100%;transform:translateX(-50%);height:1px;
		background:linear-gradient(90deg,transparent,var(--hg-rule) 20%,var(--hg-rule) calc(50% - 10px),transparent calc(50% - 10px) calc(50% + 10px),var(--hg-rule) calc(50% + 10px),var(--hg-rule) 80%,transparent)
	}
	.heading::after{bottom:1px;width:7px;height:7px;transform:translateX(-50%) rotate(45deg);border:1px solid var(--hg-brass);box-sizing:border-box}
	h2{font:500 clamp(21px,5vw,26px)/1.2 Georgia,serif;margin:0}
	p,[role=status]:not(:empty){margin:14px 0}
	.details{background:color-mix(in oklab,var(--hg-brass) 6%,transparent);border:1px solid var(--hg-rule);border-radius:12px;padding:14px;margin:16px 0;font-size:14px}
	.details p{margin:7px 0 12px}
	fieldset{border:0;padding:0;margin:0;min-width:0}
	legend{font-weight:600}
	.primary[aria-pressed=true]::before{content:'✓ Active · '}
	.details:has([aria-pressed=true]){border-color:var(--hg-accent-text)}
	strong{color:var(--hg-accent-text)}
	button{cursor:pointer;color:inherit;background:none;border:0;min-height:44px;min-width:44px;font:inherit;border-radius:12px}
	button:focus-visible{outline:2px solid var(--hg-accent-text);outline-offset:2px}
	.heading button{display:grid;place-items:center;color:var(--hg-brass);margin-right:-8px}
	.primary,.remove{width:100%}
	.primary,button:hover{background-color:color-mix(in oklab,var(--accent) 13%,var(--hg-paper));color:var(--hg-accent-text)}
	.primary{font-weight:650;border:1px solid var(--accent-border)}
	.remove{font-size:14px;margin-top:4px}
	progress {
		appearance:none;display:block;width:100%;height:8px;border:none;border-radius:8px;
		background:color-mix(in oklab,var(--text-primary) 15%,transparent);overflow:hidden;margin:8px 0
	}
	progress::-webkit-progress-bar{background:transparent}
	progress::-webkit-progress-value{background:var(--fill);border-radius:8px;transition:width .25s ease-out}
	progress::-moz-progress-bar{background:var(--fill);border-radius:8px}
	.badge{position:fixed;z-index:91;font-size:13px;padding:8px 14px;max-width:min(210px,90vw);border-radius:16px 16px 16px 6px}
	.badge.downloading{border-radius:15px;padding:0 13px;gap:7px}
	.badge progress{width:55px;margin:0;height:6px}
	.gem{width:6px;height:6px;transform:rotate(45deg);background:var(--hg-brass)}
	.percent{font-variant-numeric:tabular-nums;color:var(--hg-accent-text);font-size:12px;font-weight:650}
	@media(prefers-reduced-motion:no-preference){
		dialog[open],.badge{animation:arrive 180ms ease-out}
		@keyframes arrive{from{opacity:0;transform:translateY(6px)}}
	}
	@media(prefers-reduced-motion:reduce){progress::-webkit-progress-value{transition:none}}
</style>

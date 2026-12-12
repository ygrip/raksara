<script lang="ts">
	import { rankedSearch } from '$lib/aksa/rank';
	import { afterNavigate, goto } from '$app/navigation';
	import type { Match } from '$lib/aksa/semantic.svelte';
	import { containDialog, popupMotion } from '$lib/popup-motion';
	import { loadSearchEngine } from '$lib/aksa/search';

	let { open = $bindable(false), initialQuery = '' }: { open?: boolean; initialQuery?: string } = $props();

	let inputEl = $state<HTMLInputElement | null>(null);
	let query = $state('');
	let results = $state<Match[]>([]);
	let loading = $state(false);
	const placeholder = 'Search site…';

	let miniSearch: Awaited<ReturnType<typeof loadSearchEngine>> | undefined;
	let failure = $state(false);

	async function ensureSearchReady() {
		failure = false;
		loading = true;
		try {
			miniSearch = await loadSearchEngine();
			if (open) handleInput();
		} catch (error) {
			console.warn('[search] Index unavailable', error);
			failure = true;
		} finally {
			loading = false;
		}
	}

	afterNavigate(({ from }) => { if (from) open = false; });
	$effect(() => {
		if (open) {
			query = initialQuery;
			results = [];
			void ensureSearchReady();
		}
		return () => {
			generation++;
			if (debounce) clearTimeout(debounce);
		};
	});
	function finishClose() {
		if (!open) { query = ''; results = []; }
	}

	let generation = 0;
	let debounce: ReturnType<typeof setTimeout> | null = null;
	function handleInput() {
		const request = ++generation;
		if (debounce) clearTimeout(debounce);
		if (!query) {
			results = [];
			return;
		}
		debounce = setTimeout(async () => {
			if (!miniSearch || query.length < 2) { results = []; return; }
			const text = query;
			function show(hits: Match[]) {
				if (open && request === generation && query === text) results = hits.slice(0, 10);
			}
			try { show(await rankedSearch(text, show)); }
			catch (error) {
				console.warn('[search] Ranking unavailable', error);
				if (request === generation) failure = true;
			}
		}, 150);
	}

	function handleResultClick(href: string) {
		open = false;
		goto(href);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
	}

</script>


{#if open}
	<div use:containDialog class="search-overlay" role="dialog" aria-modal="true" aria-label="Search" tabindex="0" onkeydown={handleKeydown}>
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div in:popupMotion|global={{ scrim: true }} out:popupMotion|global={{ scrim: true, closing: true }} class="search-overlay-backdrop" onclick={() => (open = false)}></div>

		<div in:popupMotion|global out:popupMotion|global={{ closing: true }} onoutroend={finishClose} class="search-overlay-content glass-heavy">
			<div class="search-overlay-header">
				<svg width="18" height="18" viewBox="0 0 16 16" fill="none" style="flex-shrink:0">
					<circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.3"/>
					<path d="M10 10l3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
				</svg>
				<input bind:this={inputEl} bind:value={query} oninput={handleInput} {placeholder} id="search-overlay-input" type="search" autocomplete="off" aria-label="Search" />
				<button type="button" class="search-kbd" onclick={() => (open = false)}>Esc</button>
			</div>

			<div class="search-overlay-results">
				<span class="sr-only" role="status">{results.length} results</span>
				{#if failure}
					<button class="search-result-item" onclick={ensureSearchReady}>Search unavailable. Retry</button>
				{:else if loading}
					<div role="status">Loading search…</div>
				{:else if results.length}
					{#each results as r (r.href)}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<button type="button" class="search-result-item" onclick={() => handleResultClick(r.href)}>
							<div class="search-result-title">{r.title}</div>
							<div class="search-result-meta">{r.section}{#if r.category} · {r.category}{/if} · {r.score}/100 relevance</div>
						</button>
					{/each}
				{:else if query.length >= 2}
					<div class="search-empty">No results for "<em>{query}</em>"</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

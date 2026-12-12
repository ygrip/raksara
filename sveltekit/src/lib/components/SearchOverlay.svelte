<script lang="ts">
	/**
	 * SearchOverlay — MiniSearch-powered search modal.
	 * Mirrors the legacy 13-search.js behaviour.
	 * Lazy-loads search-index.json and miniSearch on first open.
	 */
	import { onMount } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { containDialog, popupMotion } from '$lib/popup-motion';
	import { loadSearchEngine, resultHref } from '$lib/aksa/search';

	let { open = $bindable(false), initialQuery = '' }: { open?: boolean; initialQuery?: string } = $props();

	let inputEl = $state<HTMLInputElement | null>(null);
	let query = $state('');
	let results = $state<Array<{ title: string; section: string; category?: string; href: string }>>([]);
	let loading = $state(false);
	let placeholder = $state('Search posts, projects, pages…');

	let miniSearch: Awaited<ReturnType<typeof loadSearchEngine>> | undefined;
	let failure = $state(false);

	// Animated placeholder phrases
	const phrases = ['Search posts…', 'Search projects…', 'Search thoughts…', 'Search tags…'];
	let phraseIdx = 0;
	let phraseCharIdx = 0;
	let phraseDir = 1;
	let phraseTimer: ReturnType<typeof setTimeout> | null = null;

	function animatePlaceholder() {
		if (!open || query.length > 0) return;
		const phrase = phrases[phraseIdx];
		if (phraseDir === 1) {
			phraseCharIdx++;
			if (phraseCharIdx > phrase.length) {
				phraseDir = -1;
				phraseTimer = setTimeout(animatePlaceholder, 2000);
				return;
			}
		} else {
			phraseCharIdx--;
			if (phraseCharIdx < 0) {
				phraseDir = 1;
				phraseIdx = (phraseIdx + 1) % phrases.length;
				phraseCharIdx = 0;
				phraseTimer = setTimeout(animatePlaceholder, 400);
				return;
			}
		}
		placeholder = phrase.slice(0, phraseCharIdx);
		phraseTimer = setTimeout(animatePlaceholder, phraseDir === 1 ? 80 : 40);
	}

	function startPlaceholderAnimation() {
		if (!open || query || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
			stopPlaceholderAnimation();
			return;
		}
		if (phraseTimer) clearTimeout(phraseTimer);
		phraseIdx = 0;
		phraseCharIdx = 0;
		phraseDir = 1;
		placeholder = '';
		animatePlaceholder();
	}

	function stopPlaceholderAnimation() {
		if (phraseTimer) { clearTimeout(phraseTimer); phraseTimer = null; }
		placeholder = 'Search posts, projects, pages…';
	}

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

	onMount(() => {
		const motion = matchMedia('(prefers-reduced-motion: reduce)');
		const syncPlaceholder = () => { if (miniSearch) startPlaceholderAnimation(); };
		motion.addEventListener('change', syncPlaceholder);
		document.addEventListener('visibilitychange', syncPlaceholder);
		return () => {
			motion.removeEventListener('change', syncPlaceholder);
			document.removeEventListener('visibilitychange', syncPlaceholder);
			stopPlaceholderAnimation();
		};
	});

	afterNavigate(({ from }) => { if (from) open = false; });
	$effect(() => {
		if (open) {
			query = initialQuery;
			results = [];
			void ensureSearchReady();
		} else {
			stopPlaceholderAnimation();
		}
		return () => {
			stopPlaceholderAnimation();
			if (debounce) clearTimeout(debounce);
		};
	});
	function finishClose() {
		if (!open) { query = ''; results = []; }
	}

	let debounce: ReturnType<typeof setTimeout> | null = null;
	function handleInput() {
		if (debounce) clearTimeout(debounce);
		if (!query) {
			results = [];
			startPlaceholderAnimation();
			return;
		}
		stopPlaceholderAnimation();
		debounce = setTimeout(() => {
			if (!miniSearch || query.length < 2) { results = []; return; }
			results = miniSearch.search(query, { prefix: true }).slice(0, 10).map(hit => ({
				title: hit.title, section: hit.section, category: hit.category,
				href: resultHref(hit.section, hit.slug)
			}));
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
				{#if loading}
					<span class="search-kbd">Loading…</span>
				{/if}
				<button type="button" class="search-kbd" onclick={() => (open = false)}>Esc</button>
			</div>

			<div class="search-overlay-results">
				<span class="sr-only" role="status">{results.length} results</span>
				{#if failure}
					<button class="search-result-item" onclick={ensureSearchReady}>Search unavailable. Retry</button>
				{:else if loading}
					<div role="status">Loading search…</div>
				{:else if results.length}
					{#each results as r}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<button type="button" class="search-result-item" onclick={() => handleResultClick(r.href)}>
							<div class="search-result-title">{r.title}</div>
							<div class="search-result-meta">{r.section}{r.category ? ` · ${r.category}` : ''}</div>
						</button>
					{/each}
				{:else if query.length >= 2}
					<div class="search-empty">No results for "<em>{query}</em>"</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

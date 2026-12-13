<script lang="ts">
	import type { PageData } from './$types';
	import type { Thought } from '$lib/types';
	import { formatDate } from '$lib/utils';
	import ShareCard from '$lib/components/ShareCard.svelte';
	import InfiniteScroll from '$lib/components/InfiniteScroll.svelte';
	import { taxonomyHref } from '$lib/taxonomy.js';

	let { data }: { data: PageData } = $props();
	const thoughts = $derived(data.thoughts);
	const config = $derived(data.config);

	const pageTitle = 'Shower Thoughts';
	const pageSubtitle = $derived((config as unknown as Record<string, unknown>)?.thoughts_subtitle as string | undefined ?? '');

	const thoughtsDescription = $derived(
		pageSubtitle || `Short notes, observations, and half-formed ideas from ${config?.author ?? config?.hero_title ?? 'the author'}, collected on ${config?.hero_title ?? 'Raksara'}.`
	);

	type SortKey = 'latest' | 'oldest' | 'az' | 'za';
	let sortKey = $state<SortKey>('latest');
	let searchQuery = $state('');
	let page = $state(1);
	const PAGE_SIZE = 15;

	const sorted = $derived.by(() => {
		let list = [...(thoughts ?? [])];
		const q = searchQuery.trim().toLowerCase();
		if (q) list = list.filter((t: Thought) => t.title.toLowerCase().includes(q) || t.body?.toLowerCase().includes(q));
		switch (sortKey) {
			case 'oldest': return list.sort((a: Thought, b: Thought) => a.date.localeCompare(b.date));
			case 'az':     return list.sort((a: Thought, b: Thought) => a.title.localeCompare(b.title));
			case 'za':     return list.sort((a: Thought, b: Thought) => b.title.localeCompare(a.title));
			default:       return list.sort((a: Thought, b: Thought) => b.date.localeCompare(a.date));
		}
	});

	const visible = $derived(sorted.slice(0, page * PAGE_SIZE));
	const hasMore = $derived(sorted.length > visible.length);
	const remaining = $derived(Math.max(0, sorted.length - visible.length));
	const ogBase = $derived(String(config?.site_url ?? config?.url ?? '').replace(/\/+$/, ''));

	function loadNextPage() {
		if (hasMore) page += 1;
	}
</script>

<svelte:head>
	<title>{pageTitle} · {config?.hero_title ?? 'Raksara'}</title>
	<meta name="description" content={thoughtsDescription} />
	<meta property="og:title" content="{pageTitle} · {config?.hero_title ?? 'Raksara'}" />
	<meta property="og:description" content={thoughtsDescription} />

	<meta property="og:type" content="website" />
	<meta property="og:url" content="{ogBase}/thoughts/" />
	<meta property="og:image" content="{ogBase}/og/defaults/thoughts-landscape.jpg" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:image" content="{ogBase}/og/defaults/thoughts-landscape.jpg" />
</svelte:head>

<div class="page-header">
	<div>
		<h1 class="page-title">{pageTitle}</h1>
		{#if pageSubtitle}
			<p class="page-subtitle">{pageSubtitle}</p>
		{/if}
	</div>
	<ShareCard title={pageTitle} summary={pageSubtitle} author={config?.author} variant="thoughts" pageCount={(thoughts ?? []).length} pageLabel="thought" itemTitles={sorted.slice(0, 4).map((t) => t.title)} />
</div>

<div class="dir-controls">
	<div class="dir-search-wrap">
		<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.3"/><path d="M11 11l3.5 3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
		<input
			id="dir-search"
			type="search"
			bind:value={searchQuery}
			placeholder="Search here…"
			class="dir-search-input"
			aria-label="Search current listing"
			oninput={() => (page = 1)}
		/>
	</div>
	<div class="dir-sort-wrap">
		<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5 3v9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M3 10.5L5 12.5L7 10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 13V4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M9 5.5L11 3.5L13 5.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
		<select
			id="dir-sort"
			bind:value={sortKey}
			class="dir-sort-select"
			aria-label="Sort listing"
			onchange={() => (page = 1)}
		>
			<option value="latest">Latest</option>
			<option value="oldest">Oldest</option>
			<option value="az">A → Z</option>
			<option value="za">Z → A</option>
		</select>
	</div>
</div>

<ul class="thoughts-list">
	{#each visible as thought (thought.slug)}
		<li class="thought-card">
			<p class="thought-body">{thought.body ?? thought.title}</p>
			<div class="thought-meta">
				{#if thought.body && thought.title}
					<span class="thought-title">{thought.title}</span>
				{/if}
				<time class="thought-date" datetime={thought.date}>{formatDate(thought.date)}</time>
				{#each (thought.tags ?? []) as tag}
					<a href={taxonomyHref('tag', tag, config)} class="tag">{tag}</a>
				{/each}
			</div>
		</li>
	{/each}
</ul>

{#if sorted.length === 0}
	<div class="empty-state" role="status">
		{#if searchQuery.trim()}
			<h3>No thoughts found</h3>
			<p>Try a different search or clear your search.</p>
			<button type="button" class="archive-reset" onclick={() => { searchQuery = ''; page = 1; }}>Clear search</button>
		{:else}
			<h3>No thoughts yet</h3>
		{/if}
	</div>
{:else}
	<InfiniteScroll
		{hasMore}
		{remaining}
		onLoadMore={loadNextPage}
	/>
{/if}

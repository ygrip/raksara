<script lang="ts">
	import { getContext } from 'svelte';
	import type { ComponentRenderProps } from '@openuidev/svelte-lang';
	import { evidenceKey, type Evidence } from './evidence';

	let { props }: ComponentRenderProps<{ ids: number[] }> = $props();
	const data = getContext<() => Evidence>(evidenceKey);
	const items = $derived(props.ids.map(id => data().citations[id]).filter(Boolean));
	const shelf = $derived(data().layout === 'ProjectShelf');
	const comparing = $derived(data().layout === 'ComparePair');
	let filter = $state('');
	let limit = $state(5);
	let categoryFilter = $state('');
	const visible = $derived(items.filter(item => {
		if (categoryFilter && item.category !== categoryFilter) return false;
		return `${item.title} ${item.category ?? ''} ${item.excerpt}`.toLowerCase().includes(filter.toLowerCase().trim());
	}));
	const categories = $derived([...new Set(items.map(item => item.category).filter(Boolean))]);
</script>

<div class="answer-sheet" class:timeline={data().layout === 'Timeline'} class:comparing>
	{#if shelf}
		<label>Find a project
			<input type="search" bind:value={filter} placeholder="Name or technology" oninput={() => limit = 5} />
		</label>
		{#if categories.length > 1}
			<details>
			<summary>By category {categoryFilter}</summary>
			<div class="distribution" aria-label="Projects per category">
				{#each categories as category}
					{@const count = items.filter(item => item.category === category).length}
					<button style:--share={`${100 * count / items.length}%`} aria-pressed={categoryFilter === category} onclick={() => {
						if (categoryFilter === category) categoryFilter = '';
						else categoryFilter = category ?? '';
						limit = 5;
					}}>{category} <b>{count}</b></button>
				{/each}
			</div>
			</details>
		{/if}
		<small aria-live="polite">{visible.length} of {items.length} projects</small>
	{/if}
	{#each visible.slice(0, limit) as item, index (item.href)}
		<div class="entry">
			{#if item.date && !shelf && !comparing}<time datetime={item.date}>{item.date.slice(0, 10)}</time>{/if}
			<a data-result href={item.href}><span>{index + 1}</span>{item.title} →</a>
			{#if comparing}
				{#if item.category}<small>{item.category}</small>{/if}
				<p>{item.excerpt}</p>
			{:else if item.excerpt}
				<details><summary>Overview</summary><p>{item.excerpt}</p></details>
			{/if}
		</div>
	{/each}
	{#if visible.length > limit}<button onclick={() => limit += 5}>Show more ({visible.length - limit})</button>{/if}
</div>

<style>
	input { display:block; width:100%; box-sizing:border-box; margin:6px 0; min-height:44px; border:1px solid var(--edge); border-radius:12px; color:inherit; background:var(--surface); padding-inline:10px; font-size:16px }
	.entry { border-top:1px solid var(--edge); margin-top:6px; padding-top:4px }
	.entry span { flex:none; display:grid; place-items:center; width:26px; height:26px; background:var(--accent-subtle); border:1px solid var(--edge); border-radius:50% 50% 50% 5px }
	.timeline .entry { border-left:2px solid var(--edge); border-top:none; padding-left:12px; position:relative }
	.timeline .entry::before { content:''; position:absolute; left:-5px; top:11px; width:8px; height:8px; background:var(--hg-accent-text); transform:rotate(45deg) }
	time { font-variant-numeric:tabular-nums; color:var(--text-secondary) }
	.distribution { display:grid; gap:4px; margin-block:10px }
	.distribution button { position:relative; justify-content:space-between; padding:6px 8px; min-height:44px }
	.distribution button::after { content:''; position:absolute; inset:auto auto 0 0; width:var(--share); height:3px; border-radius:6px; background:var(--hg-accent-text) }
	.distribution button[aria-pressed=true] { outline:2px solid var(--hg-accent-text) }
	.comparing { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr)); gap:14px }
	.comparing .entry { border-top:3px solid var(--hg-brass) }
</style>

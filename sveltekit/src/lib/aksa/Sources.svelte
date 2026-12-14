<script lang="ts">
	import { getContext } from 'svelte';
	import type { ComponentRenderProps } from '@openuidev/svelte-lang';
	import { evidenceKey, type Evidence } from './evidence';
	let { props }: ComponentRenderProps<{ ids: number[] }> = $props();
	const data = getContext<() => Evidence>(evidenceKey);
	const citations = $derived(props.ids.map(id => data().citations[id]).filter(Boolean));
	function label(title: string, index: number) {
		if (title && !data().message.toLowerCase().includes(title.toLowerCase())) return title;
		if (citations.length === 1) return 'Source';
		return `Source ${index + 1}`;
	}
</script>
<div class="answer-sheet" class:guide={data().layout === 'Guide'}>
	{#each citations as item, index (item.href)}
		{#if index === 0 && item.excerpt && !data().generated}
			<details open>
				<summary>{label(item.title, index)}</summary>
				<p>{item.excerpt}</p>
				<a data-result href={item.href} aria-label={`Open page: ${item.title}`}>Open page →</a>
			</details>
		{:else}
			<a data-result href={item.href} aria-label={`Open page: ${item.title}`}>{label(item.title, index)} →</a>
			{#if item.excerpt}<details><summary>View passage</summary><p>{item.excerpt}</p></details>{/if}
		{/if}
		{#if index === 0 && data().layout === 'Guide' && item.headings?.length}
			<nav aria-label="Guide sections">
				{#each item.headings as heading}
					<a href={item.href + '#' + heading.toLowerCase().replace(/\s+/g, '-')}>{heading}</a>
				{/each}
			</nav>
		{/if}
	{/each}
</div>
<style>
	nav { display:flex; flex-wrap:wrap; gap:6px }
	nav a { display:flex; align-items:center; min-height:44px; padding-inline:10px; color:var(--hg-accent-text); background:var(--accent-subtle); border-radius:12px }
	summary { color:var(--hg-accent-text) }
	p { padding-left:12px; border-left:2px solid var(--hg-brass) }
	.guide p { background:var(--accent-subtle); padding:10px; border-radius:0 12px 12px 0 }
	a + details { border-bottom:1px solid var(--edge) }
</style>

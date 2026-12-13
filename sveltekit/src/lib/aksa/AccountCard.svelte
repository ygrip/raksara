<script lang="ts">
	import { getContext } from 'svelte';
	import type { ComponentRenderProps } from '@openuidev/svelte-lang';
	import { evidenceKey, type Evidence } from './evidence';
	let { props }: ComponentRenderProps<{ ids: number[] }> = $props();
	const data = getContext<() => Evidence>(evidenceKey);
	const links = $derived(props.ids.map(id => data().links[id]).filter(Boolean));
	const kinds = $derived([...new Set(links.map(link => link.kind))]);
	let filter = $state('');
	let limit = $state(3);
	const visible = $derived(links.filter(link => link.kind === (filter || links[0].kind)));
</script>
<div class="answer-sheet">
	{#if kinds.length > 1}
		<label>Filter links
			<select value={filter || links[0].kind} onchange={event => { filter = event.currentTarget.value; limit = 3; }}>
				{#each kinds as kind}<option value={kind}>{kind} ({links.filter(item => item.kind === kind).length})</option>{/each}
			</select>
		</label>
	{/if}
	{#each visible.slice(0, limit) as link (link.url)}
		<div class="reference">
			<a data-result href={link.url} target="_blank" rel="noopener noreferrer">{link.label} ↗</a>
			<small>Source · <a href={link.source.href}>{link.source.title}</a></small>
		</div>
	{/each}
	{#if visible.length > limit}<button onclick={() => limit += 4}>More links</button>{/if}
</div>
<style>
	label{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px}
	select{font:inherit;background:var(--surface);color:inherit;border:1px solid var(--edge);border-radius:10px;min-height:44px;max-width:100%;padding-inline:8px}
	.reference{padding-block:6px}
	.reference+.reference{border-top:1px solid var(--edge)}
	a{color:var(--hg-accent-text)}
</style>

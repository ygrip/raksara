<script lang="ts">
	import { getContext } from 'svelte';
	import type { ComponentRenderProps } from '@openuidev/svelte-lang';
	import { evidenceKey, type Evidence } from './evidence';

	let { props }: ComponentRenderProps<{ passages: number[]; links: number[] }> = $props();
	const data = getContext<() => Evidence>(evidenceKey);
	const citations = $derived((props.passages ?? []).map(index => data().citations[index]).filter(Boolean));
	const links = $derived((props.links ?? []).map(index => data().links[index]).filter(Boolean));
	const kinds = $derived([...new Set(links.map(link => link.kind))]);
	let filter = $state('');
	let limit = $state(3);
	const visible = $derived(links.filter(link => !filter || link.kind === filter));
</script>

{#if links.length}
	<div class="references">
		{#if kinds.length > 1}
			<label>Filter links
				<select bind:value={filter} onchange={() => limit = 3}>
					<option value="">All ({links.length})</option>
					{#each kinds as kind}<option value={kind}>{kind}</option>{/each}
				</select>
			</label>
		{/if}
		{#each visible.slice(0, limit) as link (link.url)}
			<div class="reference">
				<a href={link.url} target="_blank" rel="noopener noreferrer">{link.label} ↗</a>
				<small>{link.kind} · <a href={link.source.href}>{link.source.title}</a></small>
			</div>
		{/each}
		{#if visible.length > limit}<button onclick={() => limit += 4}>More links ({visible.length - limit})</button>{/if}
	</div>
{/if}
{#each citations as item, index}
	{#if item.excerpt}
		<details open={index === 0 && !links.length}>
			<summary>{item.title}</summary>
			<p>{item.excerpt}</p>
			<a href={item.href}>Read source →</a>
		</details>
	{:else}
		<a href={item.href}>{item.title}</a>
	{/if}
{/each}

<style>
	.references,details{border:1px solid var(--hg-rule);border-radius:12px;padding:0 12px;margin:8px 0;background:color-mix(in oklab,var(--hg-paper) 93%,var(--hg-brass));line-height:1.6}
	.references{padding-block:8px}
	label{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px}
	select{font:inherit;background:var(--hg-paper);color:inherit;border:1px solid var(--hg-rule);border-radius:9px;min-height:44px;max-width:100%;padding-inline:8px}
	.reference{padding-block:6px}
	.reference+.reference{border-top:1px solid var(--hg-rule)}
	a,summary{display:block;padding:10px 0;overflow-wrap:anywhere;cursor:pointer;color:var(--hg-accent-text);text-decoration:underline;text-underline-offset:3px}
	summary{display:list-item;color:inherit;text-decoration:none;font-weight:600}
	p{margin:0}
	small{font-size:.9em;color:var(--text-secondary)}
	small a{display:inline}
</style>

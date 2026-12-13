<script lang="ts">
	import { setContext, untrack } from 'svelte';
	import { Renderer, createLibrary, defineComponent } from '@openuidev/svelte-lang';
	import { z } from 'zod';
	import { evidenceKey, type Evidence } from './evidence';
	import Sources from './Sources.svelte';
	import Collection from './Collection.svelte';
	import AccountCard from './AccountCard.svelte';

	let { data, onFailure }: { data: Evidence; onFailure: () => void } = $props();
	setContext(evidenceKey, () => data);
	const schema = () => z.object({ ids: z.array(z.number().int().nonnegative()) });
	const library = createLibrary({
		root: untrack(() => data.layout),
		components: [
			defineComponent({ name: 'Sources', description: 'Cited answer', props: schema(), component: Sources }),
			defineComponent({ name: 'Guide', description: 'Documentation with steps', props: schema(), component: Sources }),
			defineComponent({ name: 'ProjectShelf', description: 'Filterable portfolio', props: schema(), component: Collection }),
			defineComponent({ name: 'ComparePair', description: 'Compare project descriptions', props: schema(), component: Collection }),
			defineComponent({ name: 'Timeline', description: 'Dated articles', props: schema(), component: Collection }),
			defineComponent({ name: 'AccountCard', description: 'Verified external links', props: schema(), component: AccountCard })
		]
	});
	// A keyed parent mounts a fresh renderer per answer. Only a local component name
	// and numeric IDs enter the program; resolve all content through Svelte context.
	const ids = $derived.by(() => {
		if (data.links.length) return data.links.map((_, index) => index);
		return data.citations.map((_, index) => index);
	});
	const response = $derived(`root = ${data.layout}([${ids.join(',')}])`);
</script>
<Renderer {library} {response} isStreaming={false} onError={errors => {
	if (errors.some(error => error.severity !== 'warning')) {
		console.warn('[Aksa] Unable to render answer', errors);
		onFailure();
	}
}} />

<style>
	:global(.thought .answer-sheet) {
		margin-block:10px; padding:12px; border:1px solid var(--edge); border-radius:16px 16px 16px 5px;
		background:radial-gradient(ellipse at top right,var(--accent-subtle),transparent 68%),var(--surface);
		line-height:1.55; overflow-wrap:anywhere;
	}
	:global(.thought .answer-sheet a[data-result]) {
		display:flex; align-items:center; gap:8px; min-height:44px; color:var(--hg-accent-text);
		font-weight:600; text-decoration:none;
	}
	:global(.thought .answer-sheet a:hover) { text-decoration:underline; text-underline-offset:4px }
	:global(.thought .answer-sheet small) { color:var(--text-secondary); font-size:.9em }
	:global(.thought .answer-sheet summary) { cursor:pointer; min-height:44px; padding:10px 0; font-weight:600 }
	:global(.thought .answer-sheet p) { margin:4px 0 8px }
</style>

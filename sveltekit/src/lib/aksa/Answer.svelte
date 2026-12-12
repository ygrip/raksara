<script lang="ts">
	import { setContext } from 'svelte';
	import { Renderer, createLibrary, defineComponent } from '@openuidev/svelte-lang';
	import { z } from 'zod';
	import { evidenceKey, type Evidence } from './evidence';
	import Sources from './Sources.svelte';

	let { data }: { data: Evidence } = $props();
	setContext(evidenceKey, () => data);
	const library = createLibrary({
		root: 'Sources',
		components: [defineComponent({
			name: 'Sources', description: 'Cited passages and filterable links from published content',
			props: z.object({ passages: z.array(z.number()), links: z.array(z.number()) }),
			component: Sources
		})]
	});
	// Only numeric source IDs enter the OpenUI program. Never execute a
	// visitor's text, a Markdown fragment, a URL or a model output as code.
	const passages = $derived(data.citations.map((_, index) => index));
	const links = $derived(data.links.map((_, index) => index));
	const response = $derived(`root = Sources([${passages.join(',')}], [${links.join(',')}])`);
</script>
<Renderer {library} {response} isStreaming={false} />

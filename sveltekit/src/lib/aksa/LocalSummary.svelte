<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { Section } from './commands';
	import { articleText, modelCache, modelId } from './summary';

	let { headings, jump, onMood }: {
		headings: Section[];
		jump: (node: HTMLElement) => void;
		onMood: (value: string) => void;
	} = $props();

	const text = articleText();
	const supported = window.isSecureContext && 'caches' in window && 'Worker' in window && 'WebAssembly' in window;
	let worker: Worker | undefined;
	let pending = $state(false);
	let status = $state('');
	let result = $state('');
	let cached = $state(false);
	let generation = 0;
	let deadline: ReturnType<typeof setTimeout>;

	onMount(() => {
		if (supported) void caches.has(modelCache).then(exists => cached = exists).catch(error => {
			console.warn('[Aksa] Cannot inspect model cache', error);
			status = 'Browser storage unavailable. Use the page outline instead.';
		});
	});
	function stop() {
		generation++;
		clearTimeout(deadline);
		worker?.terminate();
		worker = undefined;
		pending = false;
	}
	onDestroy(stop);

	function fail() {
		stop();
		onMood('Confused');
		status = 'Local summary unavailable. Check storage or connection, or use the outline below.';
	}
	async function start() {
		if (pending) return;
		const request = ++generation;
		pending = true;
		result = '';
		status = 'Checking available storage…';
		onMood('Thinking');
		try {
			const estimate = await navigator.storage?.estimate?.();
			if (generation !== request) return;
			if (!cached && estimate?.quota && estimate.quota - (estimate.usage ?? 0) < 320_000_000) {
				fail();
				status = 'Not enough space. Free at least 320 MB or use the outline.';
				return;
			}
			status = 'Preparing local model…';
			cached = true;
			worker = new Worker(new URL('./summary.worker.ts', import.meta.url), { type: 'module' });
			worker.onerror = fail;
			worker.onmessage = ({ data }) => {
				if (generation !== request) return;
				switch (data.kind) {
					case 'progress': status = `Loading model · ${Math.round(data.bytes / 1e6)} MB`; break;
					case 'running': status = 'Summarizing in your browser…'; break;
					case 'result':
						result = data.result;
						status = 'AI summary · check against the source.';
						stop();
						onMood('Proud');
						break;
					default: fail();
				}
			};
			deadline = setTimeout(fail, 300000);
			worker.postMessage(text.slice(0, 3200));
		} catch (error) {
			console.warn('[Aksa] Could not initialize local summary', error);
			fail();
		}
	}
	async function remove() {
		stop();
		try {
			await caches.delete(modelCache);
			cached = false;
			status = 'Aksa’s model cache has been removed.';
		} catch (error) {
			console.warn('[Aksa] Cache removal failed', error);
			status = 'Could not remove the model cache. Clear site data in browser settings.';
		}
	}
</script>

<h3>Page overview</h3>
{#if text}
	<p>{text.slice(0, 260)}{#if text.length > 260}…{/if}</p>
{:else}
	<p>Open an article with text to use local summaries.</p>
{/if}
{#if text && supported}
	<details>
		<summary>Optional local AI · about 316 MB</summary>
		<p>{modelId} (English) summarizes the first 3,200 characters. Model files come from Hugging Face, the runtime from this site. Your text stays in this browser. Model files are cached here; missing files may download again. This can use significant memory.</p>
		{#if pending}
			<button onclick={() => {stop(); status = 'Cancelled.'; onMood('Idle');}}>Cancel</button>
		{:else}
			<button onclick={start}>Allow download and summarize</button>
		{/if}
	</details>
{:else if !supported}
	<p>This browser does not support local summaries.</p>
{/if}
{#if cached && !pending}<button onclick={remove}>Delete cached model</button>{/if}
<p role="status">{status}</p>
{#if result}<p>{result}</p>{/if}
{#each headings as item}<button class="source" onclick={() => jump(item.node)}>{item.label}</button>{/each}
<style>
	h3 {font-weight:650}
	summary {cursor:pointer;padding:12px 0;min-height:44px}
	button {margin:6px 0}
	.source {display:block;text-align:left;width:100%}
</style>

<script lang="ts">
	import { onMount } from 'svelte';
	import type { mountOwl } from './rig';
	let { mood, form, angle, still, scene }: { mood:string; form:string; angle:number; still:boolean; scene:string } = $props();
	let canvas: HTMLCanvasElement;
	let rig = $state.raw<ReturnType<typeof mountOwl>>();
	let fallback = $state(false);
	onMount(() => {
		let active = true;
		function onLost() {
			if (active) fallback = true;
		}
		canvas.addEventListener('webglcontextlost', onLost);
		async function load() {
			try {
				const { mountOwl } = await import('./rig');
				if (active) rig = mountOwl(canvas);
			} catch (error) {
				console.warn('[Aksa] WebGL unavailable. Guide commands still work.', error);
				fallback = true;
			}
		}
		void load();
		return () => {
			active = false;
			canvas.removeEventListener('webglcontextlost', onLost);
			rig?.destroy();
		};
	});
	$effect(() => { rig?.update({ mood, form, angle, still }); });
</script>
<div class="stage" class:still>
	<div class="motif" aria-hidden="true"></div>
	<canvas bind:this={canvas} aria-hidden="true"></canvas>
	{#if fallback}<small>3D unavailable · guide ready</small>{:else if !rig}<small>Loading Aksa…</small>{/if}
	{#key scene}
		{#if scene === 'Ripple'}<i class="wave"></i><i class="wave echo"></i>
		{:else if scene === 'Mend glass'}
			<svg aria-hidden="true" viewBox="0 0 360 150"><path d="M0 17L74 48L98 24L144 67L118 92L137 107L92 150M144 67L210 77L227 54L279 70L360 33M210 77L202 102L263 150M74 48L47 75L0 71"/></svg>
		{:else if scene === 'Tumble'}
			{#each [-2,-1,0,1,2] as n}<i class="tile" style:--n={n}></i>{/each}
		{:else if scene === 'Peek'}<i class="veil"></i>{/if}
	{/key}
</div>
<style>
	.stage {height:clamp(110px,22dvh,205px);position:relative;isolation:isolate;overflow:hidden;border-radius:20px;background:radial-gradient(ellipse at top,var(--accent-subtle),transparent),linear-gradient(145deg,#ffffff16,#0001);box-shadow:inset 0 0 0 1px var(--accent-border),inset 0 2px 2px #fff4;}
	.motif, canvas,svg,.veil{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
	.motif{background:url('/heritage/ukiran-corner-tl.webp') left top/62px no-repeat,url('/heritage/ukiran-corner-br.webp') right bottom/62px no-repeat;opacity:.54}
	small{position:absolute;left:0;bottom:8px;width:100%;text-align:center}
	i,svg{opacity:0;pointer-events:none}
	.wave{position:absolute;left:25%;top:60%;width:50%;height:28%;border:2px solid var(--accent-hover);border-radius:50%;animation:wave 1.3s ease-out}
	.echo{animation-delay:.27s}
	svg{stroke:var(--accent-hover);fill:none;stroke-width:2;stroke-dasharray:440;animation:mend 2.5s ease-in-out}
	.tile{position:absolute;top:72%;left:calc(47% + var(--n)*12%);width:25px;height:25px;border-radius:8px;background:var(--accent);border:1px solid #ffda91;animation:tumble 2.5s ease-in-out}
	.veil{background:var(--aksa-surface);animation:peek 2.5s ease-in-out}
	@keyframes wave{from{opacity:1;transform:scale(.1)}to{opacity:0;transform:scale(2)}}
	@keyframes mend{0%,100%{stroke-dashoffset:440;opacity:0}23%,58%{stroke-dashoffset:0;opacity:1}}
	@keyframes tumble{10%,90%{opacity:1;transform:none}40%,55%{opacity:.85;transform:translate(calc(var(--n)*36px),-75px) rotate(calc(132deg * var(--n)))}}
	@keyframes peek{0%,100%{opacity:1;transform:translateY(105%)}35%,55%{opacity:1;transform:none}70%{opacity:1;transform:translateY(44%)}}
	.still :is(i,svg){animation:none}
	@media(prefers-reduced-motion:reduce){i,svg{animation:none}}
</style>
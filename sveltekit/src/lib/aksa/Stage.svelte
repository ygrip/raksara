<script lang="ts">
	import { onMount } from 'svelte';
	import type { mountOwl, Pose } from './rig';
	let { mood, form, angle, still, lift, heading, engaged, perched, ready, reveal, setReady }: Pose & {
		ready: boolean; reveal: boolean; setReady: (value: boolean) => void;
	} = $props();
	let canvas: HTMLCanvasElement;
	let rig = $state.raw<ReturnType<typeof mountOwl>>();
	onMount(() => {
		let active = true;
		function onLost() {
			if (active) setReady(false);
		}
		canvas.addEventListener('webglcontextlost', onLost);
		async function load() {
			try {
				const { mountOwl } = await import('./rig');
				if (!active) return;
				rig = mountOwl(canvas, () => {
					if (active) setReady(true);
				});
			} catch (error) {
				console.warn('[Aksa] WebGL unavailable. Guide commands still work.', error);
				setReady(false);
			}
		}
		void load();
		return () => {
			active = false;
			setReady(false);
			canvas.removeEventListener('webglcontextlost', onLost);
			rig?.destroy();
		};
	});
	$effect(() => { rig?.update({ mood, form, angle, still, lift, heading, engaged, perched }); });
</script>
<div class="stage" class:wide={!!lift} class:ready class:morph={reveal}>
	<canvas bind:this={canvas} aria-hidden="true"></canvas>
</div>
<style>
	.stage, canvas {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
	.stage {opacity:0;transform-origin:50% 40%}
	.stage.ready {opacity:1}
	.stage.wide {width:160%;left:-30%}
	@media(prefers-reduced-motion:no-preference) {
		.stage.morph {animation:awaken 620ms cubic-bezier(.24,.02,.24,1)}
	}
	@keyframes awaken {
		0% {opacity:0;clip-path:ellipse(12% 4% at 50% 40%);transform:scale(.94,.9)}
		20% {opacity:.84;clip-path:ellipse(27% 17% at 50% 40%);transform:scale(.94,.9)}
		57% {opacity:1;clip-path:ellipse(65% 72% at 50% 40%);transform:scale(1.025,1.045)}
		100% {opacity:1;clip-path:ellipse(80% 85% at 50% 40%);transform:scale(1)}
	}
</style>
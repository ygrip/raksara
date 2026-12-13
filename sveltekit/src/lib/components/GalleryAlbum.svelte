<script lang="ts">
	import { buildLqipStyle, buildResponsiveAttrs } from '$lib/responsive-image';
	import type { GalleryItem, ImageManifest } from '$lib/types';

	let { gallery, imageManifest, title, description }: {
		gallery: GalleryItem[];
		imageManifest: ImageManifest | null;
		title?: string;
		description?: string;
	} = $props();

	const prints = $derived.by(() => {
		const photos: { src: string; title: string }[] = [];
		for (const item of gallery) {
			const src = item.image || item.images?.[0]?.src;
			if (!src || photos.some(photo => photo.src === src)) continue;
			photos.push({ src, title: item.title });
			if (photos.length === 3) break;
		}
		return photos;
	});
	let selected = $derived(Math.floor(prints.length / 2));
	let startX = 0;
	let startY = 0;

	function move(step: number) {
		selected = (selected + step + prints.length) % prints.length;
	}

	function startSwipe(event: TouchEvent) {
		startX = event.touches[0].clientX;
		startY = event.touches[0].clientY;
	}

	function endSwipe(event: TouchEvent) {
		const delta = event.changedTouches[0].clientX - startX;
		const vertical = event.changedTouches[0].clientY - startY;
		if (Math.abs(delta) < 42 || Math.abs(delta) <= Math.abs(vertical)) return;
		if (delta < 0) move(1);
		else move(-1);
	}
</script>

{#if prints.length}
	<section class="home-section">
		<div class="home-section-header">
			{#if title}<h2>{title}</h2>{/if}
			<a href="/gallery" aria-label="All gallery items">All gallery items →</a>
		</div>
		{#if description}<p class="home-section-desc">{description}</p>{/if}
		<div class="gallery-album">
			<div class="folio-rule" aria-hidden="true"></div>
			<div class="prints" role="group" aria-label="Gallery photos" ontouchstart={startSwipe} ontouchend={endSwipe}>
				{#each prints as photo, index (photo.src)}
					{@const lqip = buildLqipStyle(photo.src, imageManifest)}
					<button class="print" class:front={index === selected}
						class:left={(index + 1) % prints.length === selected}
						type="button" aria-label={photo.title} aria-pressed={index === selected}
						onclick={() => selected = index} disabled={prints.length === 1}>
						<span class="photo is-loading" class:lqip-shown={!!lqip} style={lqip}>
							<img {...buildResponsiveAttrs(photo.src, imageManifest, { sizes: '(max-width: 768px) 48vw, 360px', maxWidth: 960 })} alt={photo.title} />
						</span>
					</button>
				{/each}
			</div>
			{#if prints.length > 1}
				<div class="controls">
					<button type="button" aria-label="Previous photo" onclick={() => move(-1)}>
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7" /></svg>
					</button>
					<span aria-live="polite" aria-atomic="true">{selected + 1} / {prints.length}</span>
					<button type="button" aria-label="Next photo" onclick={() => move(1)}>
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
					</button>
				</div>
			{/if}
		</div>
	</section>
{/if}

<style>
	.gallery-album {
		position: relative;
		isolation: isolate;
		container-type: inline-size;
		background: radial-gradient(ellipse at top, var(--hg-tint), transparent 78%), var(--hg-frost-card);
		border: 1px solid var(--raksara-edge-border);
		border-radius: calc(var(--hg-radius) + 6px);
		box-shadow: var(--card-shadow), var(--hg-rim);
	}
	.prints {
		display: grid;
		place-items: center;
		perspective: 1100px;
		padding: max(56px, 10cqi) 0 max(34px, 6cqi);
		touch-action: pan-y pinch-zoom;
	}
	.print {
		--radius: clamp(16px, 3cqi, 32px);
		grid-area: 1 / 1;
		position: relative;
		width: 36%;
		aspect-ratio: 4 / 5;
		border-radius: var(--radius);
		padding: 0;
		border: 1px solid var(--hg-hi);
		background: linear-gradient(135deg, var(--hg-lo), var(--hg-hi) 12%, var(--hg-lo) 35%, var(--hg-brass) 65%, var(--hg-lo) 88%, var(--hg-hi));
		box-shadow: inset 0 0 0 2px #382412, inset 0 0 0 4px var(--hg-brass), 0 16px 32px #0005;
		transform: translateX(68%) rotateY(-20deg) rotate(10deg) scale(.86);
		cursor: pointer;
	}
	.print.left { transform: translateX(-68%) rotateY(20deg) rotate(-10deg) scale(.86); }
	.print.front { z-index: 2; transform: translateZ(45px) translateY(-4%) scale(1.05); cursor: default; }
	.print:only-child { width: min(64%, 440px); transform: none; }
	.photo, img { display: block; width: 100%; height: 100%; border-radius: calc(var(--radius) * .62); object-fit: cover; }
	.photo { position: absolute; inset: clamp(6px, 1.3cqi, 14px); width: auto; height: auto; overflow: hidden; box-shadow: 0 0 0 1px var(--hg-lo); }
	.print::after {
		content: ''; position: absolute; inset: 4px; pointer-events: none;
		border-radius: inherit;
		background: url('/heritage/ukiran-corner-tl.webp') left top, url('/heritage/ukiran-corner-tr.webp') right top,
			url('/heritage/ukiran-corner-bl.webp') left bottom, url('/heritage/ukiran-corner-br.webp') right bottom;
		background-size: 38% auto; background-repeat: no-repeat;
		filter: sepia(1) saturate(2) brightness(.9) drop-shadow(0 1px 2px #251508);
	}
	.controls {
		display: flex; align-items: center; justify-content: center; gap: 18px;
		padding-bottom: max(48px, 6cqi); color: var(--hg-accent-text); font-variant-numeric: tabular-nums;
	}
	.controls button {
		width: 50px; height: 50px; display: grid; place-items: center; cursor: pointer;
		border-radius: 50%; border: 1px solid var(--hg-line); color: inherit;
		background: var(--hg-gloss), var(--hg-surface); box-shadow: var(--hg-rim), var(--card-shadow);
	}
	.controls svg { width: 22px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
	.controls button:hover { border-color: currentColor; background: var(--hg-tint); }
	button:focus-visible { outline: 3px solid var(--hg-accent-text); outline-offset: 4px; }
	@media (prefers-reduced-motion: no-preference) {
		.print { transition: transform .7s cubic-bezier(.2,.85,.22,1.16); }
		.controls button { transition: transform .2s var(--hg-ease); }
		.controls button:active { transform: scale(.92); }
	}
	@container (max-width: 480px) {
		.print { width: 39%; }
		.print.left { transform: translateX(-60%) rotate(-10deg) scale(.82); }
		.print:not(.left, .front) { transform: translateX(60%) rotate(10deg) scale(.82); }
		.print.front { transform: scale(1.13); }
	}
</style>

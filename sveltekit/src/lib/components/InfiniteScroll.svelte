<script lang="ts">
	import { onMount, tick } from 'svelte';

	interface Props {
		hasMore: boolean;
		onLoadMore: () => void | Promise<void>;
		remaining?: number;
		rootMargin?: string;
	}

	let {
		hasMore,
		onLoadMore,
		remaining = 0,
		rootMargin = '600px 0px',
	}: Props = $props();

	let sentinel: HTMLDivElement;
	let observer: IntersectionObserver | null = null;
	let observeFrame = 0;
	let loading = $state(false);
	let observerSupported = $state(true);

	async function loadNextBatch() {
		if (!hasMore || loading) return;

		loading = true;
		try {
			await onLoadMore();
			await tick();
		} finally {
			loading = false;
		}
	}

	function observeSentinel() {
		if (!observer || !sentinel?.isConnected) return;
		observer.unobserve(sentinel);
		if (hasMore) observer.observe(sentinel);
	}

	function scheduleObservation() {
		if (observeFrame) cancelAnimationFrame(observeFrame);
		observeFrame = requestAnimationFrame(() => {
			observeFrame = 0;
			observeSentinel();
		});
	}

	onMount(() => {
		if (!('IntersectionObserver' in window)) {
			observerSupported = false;
			return;
		}

		observer = new IntersectionObserver(
			([entry]) => {
				if (!entry?.isIntersecting || loading || !hasMore) return;

				observer?.unobserve(sentinel);
				void loadNextBatch().finally(scheduleObservation);
			},
			{ rootMargin, threshold: 0.01 },
		);

		observeSentinel();
		return () => {
			if (observeFrame) cancelAnimationFrame(observeFrame);
			observer?.disconnect();
			observer = null;
		};
	});

	// Search, sorting, and filtering can turn hasMore back on after the list
	// previously reached its end. Re-observe so the sentinel does not remain inert.
	$effect(() => {
		const shouldObserve = hasMore;
		const remainingItems = remaining;
		if (!observer || remainingItems < 0) return;

		if (!shouldObserve) {
			observer.unobserve(sentinel);
			return;
		}
		scheduleObservation();
	});
</script>

<div
	bind:this={sentinel}
	class="infinite-scroll-sentinel"
	aria-live="polite"
	aria-busy={loading}
>
	{#if hasMore}
		{#if observerSupported}
			{#if loading}
				<span class="infinite-scroll-spinner" aria-hidden="true"></span>
				<span>Loading more…</span>
			{:else}
				<span class="infinite-scroll-hint">
					{remaining > 0 ? `${remaining} more item${remaining === 1 ? '' : 's'}` : 'More items available'}
				</span>
			{/if}
		{:else}
			<button type="button" class="infinite-scroll-fallback" onclick={loadNextBatch}>
				Load more{remaining > 0 ? ` (${remaining} remaining)` : ''}
			</button>
		{/if}
	{:else}
		<span class="infinite-scroll-end">You’ve reached the end.</span>
	{/if}
</div>

<style>
	.infinite-scroll-sentinel {
		min-height: 68px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		padding: 1.25rem 1rem;
		color: var(--text-secondary);
		font-size: 0.85rem;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	.infinite-scroll-spinner {
		width: 1.1rem;
		height: 1.1rem;
		border: 2px solid var(--hg-rule, var(--border-color));
		border-top-color: var(--hg-accent-text, var(--accent));
		border-radius: 999px;
		animation: infinite-scroll-spin 0.75s linear infinite;
	}

	.infinite-scroll-hint {
		opacity: 0.82;
	}

	.infinite-scroll-end {
		display: inline-flex;
		align-items: center;
		gap: 0.75rem;
		color: var(--text-tertiary);
		letter-spacing: 0.02em;
	}

	.infinite-scroll-end::before,
	.infinite-scroll-end::after {
		content: '';
		width: 28px;
		height: 1px;
		background: linear-gradient(90deg, transparent, var(--hg-line-strong, var(--accent)), transparent);
		opacity: 0.7;
	}

	.infinite-scroll-fallback {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		border: 1px solid var(--hg-glass-edge, var(--accent-border));
		border-radius: 999px;
		background: var(--hg-gloss, none), var(--hg-glass-fill, var(--accent-subtle));
		box-shadow: var(--hg-glass-shadow, none);
		color: var(--text-primary);
		padding: 0.5rem 1.35rem;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.2s ease, border-color 0.2s ease, transform 0.2s var(--hg-ease, ease);
	}

	.infinite-scroll-fallback:hover,
	.infinite-scroll-fallback:focus-visible {
		border-color: var(--hg-accent-text, var(--accent));
		background: var(--hg-gloss, none), var(--hg-glass-fill-hover, var(--bg-hover));
		transform: translateY(-1px);
	}

	.infinite-scroll-fallback:focus-visible {
		outline: 2px solid var(--hg-accent-text, var(--accent));
		outline-offset: 3px;
	}

	@keyframes infinite-scroll-spin {
		to { transform: rotate(360deg); }
	}

	@media (prefers-reduced-motion: reduce) {
		.infinite-scroll-spinner {
			animation: none;
		}
		.infinite-scroll-fallback {
			transition: none;
		}
		.infinite-scroll-fallback:hover {
			transform: none;
		}
	}
</style>

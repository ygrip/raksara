<script lang="ts">
	let { parents, title, heading = false }: {
		parents: { title: string; href: string }[];
		title?: string;
		heading?: boolean;
	} = $props();
	let expanded = $state(false);
</script>

<nav class="path" class:parents-only={!title} aria-label="Breadcrumb">
	{#if title || parents.length > 1}
	<button class="folder" type="button" aria-label="Show ancestor folders" aria-expanded={expanded} onclick={() => expanded = !expanded}>
		<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h3.1a1.5 1.5 0 0 1 1.06.44l.84.85a.5.5 0 0 0 .36.21h3.64A1.5 1.5 0 0 1 14 7v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12z" stroke="currentColor" stroke-width="1.2"/><path d="M5 9h.01M8 9h.01M11 9h.01" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
	</button>
	{/if}
	<div class="path-text">
		<div class="parents">
			{#each parents as parent, i}
				{#if expanded || i === parents.length - 1}
					{#if expanded && i > 0}<span aria-hidden="true"> / </span>{/if}
					<a href={parent.href}>{#if !expanded || i === 0}<span aria-hidden="true">‹ </span>{/if}{parent.title}</a>
				{/if}
			{/each}
		</div>
		{#if heading}<h1 aria-current="page">{title}</h1>{:else if title}<span class="title" aria-current="page">{title}</span>{/if}
	</div>
</nav>

<style>
	.path { display: flex; align-items: center; gap: 14px; min-width: 0; }
	.folder { display: grid; place-items: center; flex: 0 0 44px; width: 44px; height: 44px; border: 1px solid var(--hg-line-strong, var(--border-color)); border-radius: 14px; background: var(--hg-glass-fill, var(--bg-secondary)); color: var(--hg-accent-text, var(--accent)); }
	.folder { cursor: pointer; }
	.folder:focus-visible { outline: 2px solid var(--hg-accent-text, var(--accent)); outline-offset: 3px; }
	.folder svg { width: 19px; height: 19px; }
	.path-text { min-width: 0; }
	.parents { color: var(--hg-accent-text, var(--accent)); font-size: 13px; line-height: 1.4; overflow-wrap: anywhere; }
	.parents a { color: inherit; text-decoration: none; }
	.parents-only { gap: 8px; }
	.parents-only a { display: inline-flex; align-items: center; min-height: 44px; max-width: 100%; gap: 6px; font-size: 15px; }
	.parents-only a span { font-size: 22px; }
	.parents a:hover { text-decoration: underline; }
	.parents a:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
	.title, h1 { display: block; margin: 3px 0 0; color: var(--text-primary); font: 600 21px/1.2 var(--hg-display, serif); overflow-wrap: anywhere; }
</style>

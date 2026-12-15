<script lang="ts">
	import '../../../article-route.css';
	import { onDestroy, onMount, tick } from 'svelte';
	import type { PageData } from './$types';
	import { initArticleFeatures } from '$lib/markdown';
	import Giscus from '$lib/components/Giscus.svelte';
	import ShareCard from '$lib/components/ShareCard.svelte';
	import { shouldShowGiscus, getGiscusConfig, buildPostMeta, buildBreadcrumbSchema, composeTitle, serializeJsonLd, truncateDescription } from '$lib/seo';
	import { assetUrl, formatDate, humanize } from '$lib/utils';
	import { buildLqipStyle, buildResponsiveAttrs } from '$lib/responsive-image';
	import ContentFooter from '$lib/components/ContentFooter.svelte';
	import { taxonomyHref } from '$lib/taxonomy.js';
	import { registerReader } from '$lib/reading-mode';
	import { readingFocus } from '$lib/actions/reading-focus';
	import PathBreadcrumb from '$lib/components/PathBreadcrumb.svelte';

	type ChapterNav = { title: string; href: string };

	let { data }: { data: PageData } = $props();
	const post = $derived(data.post);
	const markdown = $derived(data.markdown);
	const config = $derived(data.config);
	const imageManifest = $derived(data.imageManifest ?? null);
	const renderedHtml = $derived.by(() => {
		const html = data.renderedHtml ?? '';
		if (!isPoem) return html;
		// Preserve the original heading and anchor; stop at the next peer section.
		return html.replace(
			/(?:<hr>\s*)?(<h2 id="(?:reading-notes|catatan-pembacaan)">(?:Reading Notes|Catatan Pembacaan)<\/h2>)([\s\S]+?)(?=<h[12]\b|$)/gi,
			'<details class="reading-notes"><summary>$1</summary>$2</details>'
		);
	});
	const articleCoverSizes = '(max-width: 832px) calc(100vw - 32px), 800px';

	let articleEl: HTMLElement | null = null;
	let featuresInitialized = $state(false);

	// Derived article type
	const postType = $derived(post?.type ?? 'blog');
	const isPoem = $derived(postType === 'poem');
	const isNovel = $derived(postType === 'novel' || postType === 'chapters');

	// Chapter (series) navigation
	const allPosts = $derived(data.allPosts ?? []);
	const manualNextPage = $derived(data.nextPage ?? null);
	const manualPreviousPage = $derived(data.previousPage ?? null);
	const seriesSlug = $derived(post?.series ?? post?.dir ?? null);
	const chapterOrder = (item: import('$lib/types').Post): number => {
		const explicit = Number((item as import('$lib/types').Post & { order?: string | number }).chapter ?? (item as import('$lib/types').Post & { order?: string | number }).order ?? NaN);
		if (Number.isFinite(explicit) && explicit > 0) return explicit;
		const fromSlug = item.slug?.match(/(?:^|\/)ch-(\d+)(?:$|[^0-9])/i);
		if (fromSlug?.[1]) return Number(fromSlug[1]);
		return Number.POSITIVE_INFINITY;
	};
	const seriesPosts = $derived(
		seriesSlug ? allPosts.filter((p: import('$lib/types').Post) => (p.series ?? p.dir) === seriesSlug).sort((a: import('$lib/types').Post, b: import('$lib/types').Post) => {
			const aIdx = chapterOrder(a);
			const bIdx = chapterOrder(b);
			if (aIdx !== bIdx) return aIdx - bIdx;
			if (a.date !== b.date) return a.date.localeCompare(b.date);
			return a.slug.localeCompare(b.slug);
		}) : []
	);
	const currentIdx = $derived(seriesPosts.findIndex((p: import('$lib/types').Post) => p.slug === post?.slug));
	const prevChapter = $derived(currentIdx > 0 ? seriesPosts[currentIdx - 1] : null);
	const nextChapter = $derived(currentIdx >= 0 && currentIdx < seriesPosts.length - 1 ? seriesPosts[currentIdx + 1] : null);
	const chapterPrevNav = $derived(manualPreviousPage ?? (prevChapter ? { title: prevChapter.title, href: `/blog/post/${prevChapter.slug}` } : null));
	const chapterNextNav = $derived(manualNextPage ?? (nextChapter ? { title: nextChapter.title, href: `/blog/post/${nextChapter.slug}` } : null));
	const breadcrumbs = $derived((post?.slug ?? '').split('/').filter(Boolean));
	const parentCrumbs = $derived([
		{ title: 'Blog', href: '/blog' },
		...breadcrumbs.slice(0, -1).map((part, index) => ({
			title: humanize(part),
			href: `/blog/dir/${breadcrumbs.slice(0, index + 1).join('/')}`,
		})),
	]);

	// SEO/Giscus
	const giscusConfig = $derived(config ? getGiscusConfig(config) : null);
	const showGiscus = $derived(config ? shouldShowGiscus(config, 'blog', post?.comments_enabled) : false);
	const pageMeta = $derived(post && config ? buildPostMeta(post, config, post.slug) : null);
	const breadcrumbJsonLd = $derived(
		post && config
			? buildBreadcrumbSchema(
					[
						{ name: 'Home', url: '/' },
						{ name: 'Blog', url: '/blog/' },
						{ name: post.title, url: `/blog/post/${post.slug}/` },
					],
					String(config.site_url ?? config.url ?? '')
				)
			: null
	);

	// BL-009: reading mode toggle (persisted in sessionStorage)
	let readingMode = $state(false);
	onMount(() => {
		try { readingMode = sessionStorage.getItem('readingMode') === '1'; }
		catch (error) { console.warn('Could not restore reading mode', error); }
		document.body.classList.toggle('reading-mode', readingMode);
		return registerReader(setReadingMode);
	});
	onDestroy(() => {
		if (typeof window === 'undefined') return;
		document.body.classList.remove('reading-mode');
	});
	function setReadingMode(enabled: boolean) {
		readingMode = enabled;
		try { sessionStorage.setItem('readingMode', String(Number(enabled))); }
		catch (error) { console.warn('Could not save reading mode', error); }
		document.body.classList.toggle('reading-mode', readingMode);
	}

	// BL-010: comic scroll mode toggle
	const isComic = $derived(postType === 'comic');
	let comicScrollMode = $state<'scroll' | 'page'>('scroll');
	onMount(() => {
		const saved = sessionStorage.getItem('comicScrollMode');
		if (saved === 'page' || saved === 'scroll') comicScrollMode = saved;
	});
	function toggleComicMode() {
		comicScrollMode = comicScrollMode === 'scroll' ? 'page' : 'scroll';
		sessionStorage.setItem('comicScrollMode', comicScrollMode);
	}

	const modifiedTime = $derived(
		post
			? post.updated ?? post.modified ?? post.date
			: undefined
	);

	// Article HTML is rendered in load() so SSR/static output contains the body.
	// Client mount only upgrades interactive markdown features.
	onMount(async () => {
		await tick();
		if (articleEl) {
			await initArticleFeatures(articleEl);
			featuresInitialized = true;
		}
		if (location.hash) {
			const target = document.querySelector(location.hash);
			if (target) target.scrollIntoView({ behavior: 'smooth' });
		}
	});
</script>

<svelte:head>
	<title>{composeTitle(post?.title ?? 'Post', config?.hero_title ?? config?.title ?? '')}</title>
	<meta name="description" content={truncateDescription(pageMeta?.description ?? '')} />
	{#if pageMeta}
		<link rel="canonical" href={pageMeta.url} />
		<meta property="og:title" content={pageMeta.title} />
		<meta property="og:description" content={pageMeta.description ?? ''} />
		<meta property="og:url" content={pageMeta.url} />
		<meta property="og:type" content="article" />
		{#if post?.date}
			<meta property="article:published_time" content={post.date} />
		{/if}
		{#if modifiedTime}
		<meta property="article:modified_time" content={modifiedTime}/>
		{/if}
		<meta name="twitter:card" content="summary_large_image" />
		<meta name="twitter:title" content={pageMeta.title} />
		<meta name="twitter:description" content={pageMeta.description ?? ''} />
		{#if post?.ogImage?.landscape || pageMeta?.image}
			{@const ogLandscape = post?.ogImage?.landscape ?? pageMeta?.image}
			{@const ogPortrait = post?.ogImage?.portrait}
			<meta property="og:image" content={ogLandscape} />
			<meta property="og:image:width" content="1200" />
			<meta property="og:image:height" content="630" />
			{#if ogPortrait}
				<meta property="og:image" content={ogPortrait} />
				<meta property="og:image:width" content="1080" />
				<meta property="og:image:height" content="1350" />
			{/if}
			<meta name="twitter:image" content={ogLandscape} />
		{/if}
		{#if pageMeta.jsonLd}
			{@html `<script type="application/ld+json">${serializeJsonLd(pageMeta.jsonLd)}</script>`}
		{/if}
	{/if}
	{#if breadcrumbJsonLd}
		{@html `<script type="application/ld+json">${serializeJsonLd(breadcrumbJsonLd)}</script>`}
	{/if}
</svelte:head>

<div class="reading-progress" aria-hidden="true"></div>
<article
	bind:this={articleEl}
	class="post-article"
	class:poem-layout={isPoem}
	class:novel-layout={isNovel}
	class:reading-mode={readingMode}
	class:comic-layout={isComic}
	class:comic-page-mode={isComic && comicScrollMode === 'page'}
>
	<!-- BL-009 / BL-010: top bar with reading mode + comic mode toggles -->
	<div class="article-top-bar">
		<PathBreadcrumb parents={parentCrumbs} />
		<div class="article-actions">
			{#if isComic}
				<button onclick={toggleComicMode} class="reading-mode-btn comic-mode-btn">
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M5 2v12" stroke="currentColor" stroke-width="1.3"/></svg>
					{comicScrollMode === 'scroll' ? 'Page mode' : 'Scroll mode'}
				</button>
			{/if}
			<button onclick={() => setReadingMode(!readingMode)} class="reading-mode-btn" class:active={readingMode} aria-pressed={readingMode} aria-label={readingMode ? 'Exit reading mode' : 'Enter reading mode'}>
				<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3 2.5h7.5A2.5 2.5 0 0113 5v8.5H5.5A2.5 2.5 0 003 11V2.5z" stroke="currentColor" stroke-width="1.3"/><path d="M5.5 5.5h5M5.5 8h4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
				{readingMode ? 'Exit' : 'Read'}
			</button>

			{#if post}
			<ShareCard
				title={post.title}
				summary={post.summary}
				author={post.author ?? config?.author}
				coverUrl={assetUrl(post.cover)}
				tags={post.tags}
				date={post.date}
			/>
			{/if}
		</div>
	</div>

	<header class="article-header" class:poem-header={isPoem} use:readingFocus>
		{#if post?.category || post?.status}
			<div class="article-header-context">
				{#if post?.category}<a href={taxonomyHref('category', post.category, config)} class="post-card-category">{post.category}</a>{/if}
				{#if post?.status}<span class="status-chip status-{post.status}">{post.status}</span>{/if}
			</div>
		{/if}
		<h1>{post?.title ?? ''}</h1>
		<div class="article-meta">
			<div class="article-meta-primary">
				{#if post?.date}
					<time class="article-date" datetime={post.date}>
						<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
						{formatDate(post.date)}
					</time>
				{/if}
				{#if post?.author}
					<span class="article-author">{post.author}</span>
				{/if}
			</div>
			{#if post?.tags?.length}
				<div class="article-tags">
					{#each post.tags as tag}
						<a href={taxonomyHref('tag', tag, config)} class="tag">{tag}</a>
					{/each}
				</div>
			{/if}
		</div>
	</header>

	{#if post?.cover}
		{@const coverLqip = buildLqipStyle(post.cover, imageManifest)}
		<div class="cover-stage" style={coverLqip}>
			<div class="article-cover is-loading" class:lqip-shown={!!coverLqip}>
				<img {...buildResponsiveAttrs(post.cover, imageManifest, { sizes: articleCoverSizes, eager: true })} alt="" />
			</div>
		</div>
	{/if}

	{#if renderedHtml}
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		<div class="article-body" class:poem-body={isPoem} class:novel-body={isNovel}>{@html renderedHtml}</div>
	{:else if !markdown}
		<p style="color: var(--text-secondary);">Post not found.</p>
	{:else}
		<p style="color: var(--text-tertiary);">Loading…</p>
	{/if}

	<!-- Chapter navigation (series) -->
	{#if chapterPrevNav || chapterNextNav}
		<nav class="post-nav" aria-label="Chapter navigation">
			{#if chapterPrevNav}
				<a href={chapterPrevNav.href} class="post-nav-link">
					<span class="post-nav-label"><svg class="post-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m14 6-6 6 6 6M8 12h12" /></svg>Previous</span>
					<span class="post-nav-title">{chapterPrevNav.title}</span>
				</a>
			{:else}
				<span></span>
			{/if}
			{#if chapterNextNav}
				<a href={chapterNextNav.href} class="post-nav-link next">
					<span class="post-nav-label">Next<svg class="post-nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m10 6 6 6-6 6M16 12H4" /></svg></span>
					<span class="post-nav-title">{chapterNextNav.title}</span>
				</a>
			{/if}
		</nav>
	{/if}

	<!-- Giscus comments -->
	{#if showGiscus && giscusConfig}
		<Giscus
			repo={giscusConfig.repo}
			repoId={giscusConfig.repoId}
			category={giscusConfig.category}
			categoryId={giscusConfig.categoryId}
			term={post?.slug}
			mapping="specific"
			theme="dark_dimmed"
		/>
	{/if}
</article>
<ContentFooter author={config?.author} logo={config?.logo} />

<style>
	:global(#app) .post-nav-link { border-radius: 30px 16px 16px 30px; }
	:global(#app) .post-nav-link.next { border-radius: 16px 30px 30px 16px; }
	.poem-layout :global(.article-body p) {
		text-align: center;
		font-style: italic;
		line-height: 2;
	}
	.novel-layout :global(.article-body) {
		font-size: 1.1rem;
		line-height: 1.85;
	}
	.article-actions {
		display: flex;
		gap: 8px;
		align-items: center;
	}
	@media (max-width: 640px) {
		.article-actions {
			margin-left: auto;
		}
	}
	/* The shared breadcrumb renders nav.path; the compact reading bar uses
	   the same motion tokens as the existing toolbar, scoped to this post. */
	:global(#app) .post-article.reading-mode .article-top-bar :global(nav.path) {
		width: fit-content;
		max-width: 100%;
		flex: 0 1 auto;
		gap: 4px;
		transition: opacity var(--duration-quick) var(--rk-ease-out),
			max-width var(--duration-fast) var(--rk-ease-out),
			translate var(--duration-fast) var(--rk-ease-out),
			visibility 0s;
	}
	:global(html.is-reading #app) .post-article.reading-mode .article-top-bar {
		flex-flow: row nowrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0;
		padding-inline: 6px;
	}
	:global(html.is-reading #app) .post-article.reading-mode .article-top-bar :global(nav.path) {
		max-width: 0;
		/* Expanded ancestors can otherwise wrap into a tall invisible column. */
		max-height: 44px;
		opacity: 0;
		visibility: hidden;
		overflow: hidden;
		pointer-events: none;
		translate: 0 calc(var(--distance-small) * -1);
		transition-delay: 0s, 0s, 0s, var(--duration-fast);
	}
	:global(html.is-reading #app) .post-article.reading-mode .article-top-bar .article-actions {
		flex-shrink: 0;
	}
	@media (prefers-reduced-motion: reduce) {
		:global(#app) .post-article.reading-mode .article-top-bar :global(nav.path) {
			transition: none;
		}
	}
	:global(#app) .post-article.reading-mode .article-top-bar :global(nav.path .parents a) {
		padding-inline: 12px;
		border: 1px solid var(--hg-line);
		border-radius: 999px;
		background: color-mix(in oklab, var(--hg-surface) 92%, transparent);
		box-shadow: inset 0 1px 0 rgb(255 255 255 / .08);
		font-weight: 600;
	}
	:global(#app) .post-article.reading-mode .article-top-bar :global(nav.path .parents a:hover) {
		border-color: var(--hg-accent-text);
		background: color-mix(in oklab, var(--accent) 12%, var(--hg-surface));
	}
	:global(#app) .post-article.reading-mode .article-actions {
		--reader-control-fill: color-mix(in oklab, var(--hg-surface) 97%, transparent);
	}
	:global(#app) .post-article.reading-mode .article-actions .reading-mode-btn.active {
		background: var(--hg-glass-fill), var(--reader-control-fill);
	}
	:global(#app) .post-article.reading-mode .article-actions .reading-mode-btn.active:hover {
		background: var(--hg-glass-fill-hover), var(--reader-control-fill);
	}
	:global(#app) .post-article.reading-mode .article-actions :global(.share-btn) {
		background: var(--reader-control-fill);
	}
	:global(#app) .post-article.reading-mode .article-actions :global(.share-btn:hover) {
		background: color-mix(in oklab, var(--accent) 12%, var(--hg-surface));
	}
	/* BL-010: comic layout */
	.comic-layout :global(.article-body img) {
		display: block;
		width: 100%;
		max-width: 800px;
		margin-inline: auto;
		border-radius: 0.5rem;
	}
	.comic-page-mode :global(.article-body img) {
		max-height: 90vh;
		object-fit: contain;
		scroll-snap-align: start;
	}
	.comic-page-mode :global(.article-body) {
		scroll-snap-type: y mandatory;
		overflow-y: scroll;
		max-height: 100vh;
	}
</style>

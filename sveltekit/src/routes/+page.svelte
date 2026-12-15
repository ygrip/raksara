<script lang="ts">
	import { onMount } from 'svelte';
	import { attachScrollDepth, attachScrollReveals } from '$lib/actions/scroll-motion';
	import { tilt } from '$lib/actions/tilt';
	import GalleryAlbum from '$lib/components/GalleryAlbum.svelte';
	import PortfolioBorderBeam from '$lib/components/PortfolioBorderBeam.svelte';
	import type { PageData } from './$types';
	import { page } from '$app/state';
	import { dotFieldEntries, resolveDotFieldQuality } from '$lib/dot-field';
	import { assetUrl, formatDate } from '$lib/utils';
	import { buildLqipStyle, buildResponsiveAttrs, pickResponsiveSrc } from '$lib/responsive-image';
	import { rewriteTaxonomyHref } from '$lib/taxonomy.js';
	import SocialMeta from '$lib/components/SocialMeta.svelte';
	import { buildWebSiteSchema, buildPersonSchema, resolveDefaultOgImage, serializeJsonLd, truncateDescription } from '$lib/seo';

	let { data }: { data: PageData } = $props();
	const bundle        = $derived(data.bundle);
	const config        = $derived(data.config ?? bundle?.config);
	const gallery       = $derived(data.gallery);
	const imageManifest = $derived(data.imageManifest ?? null);
	const homePageConfig = $derived(data.homePageConfig ?? null);

	// Hero fields — YAML takes precedence over config.json
	const hero         = $derived(homePageConfig?.hero);
	const heroTitle    = $derived(hero?.title ?? config?.hero_title ?? config?.title ?? '');
	const heroSubtitle = $derived(hero?.subtitle ?? config?.hero_subtitle ?? config?.description ?? '');
	const heroDotField = $derived(hero?.dot_field ?? hero?.dotField ?? null);
	const heroDotEntries = $derived(
		dotFieldEntries(hero?.images, heroDotField).map((entry) => {
			const maxWidth = resolveDotFieldQuality(entry.quality ?? heroDotField?.quality).maxSourceWidth;
			return {
				...entry,
				src: pickResponsiveSrc(entry.src, imageManifest, maxWidth),
			};
		})
	);
	let heroVisual: HTMLDivElement | null = $state(null);
	let homeHero: HTMLElement | null = null;
	let DotField: any = $state(null);

	// The dot portrait is decorative and expensive to parse/initialise on low-end
	// mobile CPUs. Keep it out of the initial route chunk and load it once the
	// first paint/load work has settled.
	onMount(() => {
		let cancelled = false;
		let idleHandle: number | undefined;
		let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
		const idleApi = window as unknown as {
			requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
			cancelIdleCallback?: (handle: number) => void;
		};

		const loadDotField = async () => {
			const module = await import('$lib/components/DotField.svelte');
			if (!cancelled) DotField = module.default;
		};

		const scheduleLoad = () => {
			if (typeof idleApi.requestIdleCallback === 'function') {
				idleHandle = idleApi.requestIdleCallback(() => void loadDotField(), { timeout: 1800 });
			} else {
				timeoutHandle = setTimeout(() => void loadDotField(), 600);
			}
		};

		if (document.readyState === 'complete') scheduleLoad();
		else window.addEventListener('load', scheduleLoad, { once: true });

		return () => {
			cancelled = true;
			window.removeEventListener('load', scheduleLoad);
			if (idleHandle !== undefined) idleApi.cancelIdleCallback?.(idleHandle);
			if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
		};
	});

	// Mobile and unsupported-browser fallback for the scroll-driven homepage.
	onMount(() => {
		if (!homeHero) return;
		const detachDepth = attachScrollDepth(homeHero, 420);
		const detachReveals = attachScrollReveals(
			homeHero.parentElement ?? homeHero,
			'.home-section-header, .home-section .post-card, .home-section .portfolio-card, .home-section .home-info-card, .home-section .home-link-item, .home-section .thought-card, .home-section .gallery-album'
		);
		return () => {
			detachDepth();
			detachReveals();
		};
	});

	// SEO
	const seoTitle       = $derived(homePageConfig?.seo?.title ?? config?.hero_title ?? config?.title ?? '');
	const seoDescription = $derived(truncateDescription(homePageConfig?.seo?.description ?? config?.description ?? config?.hero_subtitle ?? ''));
	const seoKeywords    = $derived(homePageConfig?.seo?.keywords ?? []);

	const siteUrl = $derived(
		String(config?.site_url || config?.url || page.url.origin).replace(/\/+$/, '')
	);
	const latestModified = $derived.by(() => {
		const dates: string[] = [];
		for (const post of bundle?.posts ?? []) {
			const candidate = (post as { updated?: string; modified?: string; date?: string }).updated
				?? (post as { updated?: string; modified?: string; date?: string }).modified
				?? post.date;
			if (candidate) dates.push(String(candidate));
		}
		for (const thought of bundle?.thoughts ?? []) {
			if (thought.date) dates.push(String(thought.date));
		}
		const profileDate = (data.profile as { updated?: string; date?: string } | null)?.updated
			?? data.profile?.date;
		if (profileDate) dates.push(String(profileDate));
		dates.sort();
		return dates.at(-1);
	});
	const webSiteJsonLd = $derived(config ? buildWebSiteSchema(config, siteUrl, { dateModified: latestModified }) : null);
	const personJsonLd  = $derived(config?.author ? buildPersonSchema(config, siteUrl, data.profile) : null);
	const socialImage   = $derived(resolveDefaultOgImage('/', siteUrl, config?.og_defaults));

	// Sections from YAML, or fall back to legacy hardcoded order
	const enabledSections = $derived(
		homePageConfig?.sections?.filter((s) => s.enabled !== false) ?? []
	);
	// The generated directory is supplemental; preserve authored section order.
	const directory = $derived(enabledSections.find(section => section.id === 'primary-sitelinks'));
	const contentSections = $derived(enabledSections.filter(section => section.id !== 'primary-sitelinks'));
	const useLegacyLayout = $derived(enabledSections.length === 0);

	// Small wayfinding marks; custom destinations use the same compass.
	const directoryGlyphs: Record<string, string> = {
		profile: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
		blog: 'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',
		portfolio: 'M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M10 12v3h4v-3',
		documentation: 'M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14',
		about: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20Zm0-6v-5m0-3h.01',
		contact: 'M3 5h18v14H3z M3 6l9 7 9-7'
	};
	const directoryCompass = 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20Zm4-14-2 6-6 2 2-6 6-2Z';

	// Legacy layout derived values
	const postThumbSizes  = '(max-width: 480px) 100px, (max-width: 640px) 120px, 180px';

	function blogPostHref(slug: string): string { return `/blog/post/${slug}/`; }
	function portfolioHref(slug: string): string { return `/portfolio/${slug}/`; }

	// Resolve posts/portfolio for a given section config
	function getSectionPosts(section: typeof enabledSections[number]) {
		const all = bundle?.posts ?? [];
		if (!section.categories?.length) return all.slice(0, section.limit ?? all.length);
		const cats = section.categories;
		const filtered = all.filter(
			(p) => cats.includes(p.category ?? '') || p.tags?.some((t) => cats.includes(t))
		);
		return filtered.slice(0, section.limit ?? filtered.length);
	}

	function getSectionPortfolio(section: typeof enabledSections[number]) {
		const all = bundle?.portfolio ?? [];
		const filtered = section.featuredOnly ? all.filter((p) => p.featured) : all;
		return filtered.slice(0, section.limit ?? filtered.length);
	}

	function getSectionThoughts(section: typeof enabledSections[number]) {
		return (bundle?.thoughts ?? []).slice(0, section.limit ?? 2);
	}
</script>

<svelte:head>
	<title>{seoTitle}</title>
	<meta name="description" content={seoDescription} />
	{#if seoKeywords.length}
		<meta name="keywords" content={seoKeywords.join(', ')} />
	{/if}
	{#if webSiteJsonLd}
		{@html `<script type="application/ld+json">${serializeJsonLd(webSiteJsonLd)}</script>`}
	{/if}
	{#if personJsonLd}
		{@html `<script type="application/ld+json">${serializeJsonLd(personJsonLd)}</script>`}
	{/if}
</svelte:head>

<SocialMeta title={seoTitle} description={seoDescription} url={`${siteUrl}/`} image={socialImage} />

<!-- ── Hero ─────────────────────────────────────────── -->
<section class="home-hero dot-hero" class:with-companion={config?.aksa?.enabled !== false} id="profile-hero" bind:this={homeHero}>
	<div class="home-hero-aurora" aria-hidden="true"></div>
	{#if DotField}
		<DotField
			entries={heroDotEntries}
			density={heroDotField?.density}
			quality={heroDotField?.quality}
			anchor={heroVisual}
			className="hero-dot-field"
		/>
	{/if}
	<div class="home-hero-content">
		<div class="folio-rule" aria-hidden="true"></div>
		<div class="home-hero-copy">
			{#if hero?.eyebrow}
				<p class="home-hero-eyebrow">{hero.eyebrow}</p>
			{/if}
			<h1 class="home-hero-title" aria-label={heroTitle}>
				<span class="accent-gradient">{heroTitle}</span>
			</h1>
			{#if heroSubtitle}
				<p class="home-hero-subtitle">{heroSubtitle}</p>
			{/if}
			{#if hero?.description}
				<p class="home-hero-description">{hero.description}</p>
			{/if}
			{#if hero?.links?.length}
				<nav class="home-hero-work" aria-label="Projects mentioned in the introduction">
					{#each hero.links as link}
						<a href={link.href}>{link.label}<span aria-hidden="true"> ↗</span></a>
					{/each}
				</nav>
			{/if}
			{#if hero?.actions?.length}
				<div class="home-hero-actions">
					{#each hero.actions as action}
						<a href={action.href} class="home-btn home-btn-{action.variant ?? 'secondary'}">
							{action.label}
						</a>
					{/each}
				</div>
			{/if}
		</div>

		<div class="home-hero-visual" aria-hidden="true" bind:this={heroVisual}></div>
	</div>
	<div class="hero-waves" aria-hidden="true">
		<svg class="hero-wave hero-wave-back" viewBox="0 0 1440 80" preserveAspectRatio="none"><path d="M0,45 C100,20 200,55 360,30 C480,12 560,50 720,35 C850,22 1000,55 1140,28 C1280,8 1380,42 1440,38 L1440,80 L0,80 Z"/></svg>
		<svg class="hero-wave hero-wave-front" viewBox="0 0 1440 80" preserveAspectRatio="none"><path d="M0,38 C80,52 180,15 320,42 C430,60 540,18 700,40 C820,55 960,12 1100,45 C1220,62 1340,22 1440,35 L1440,80 L0,80 Z"/></svg>
	</div>
</section>

<!-- ── YAML-driven sections ──────────────────────────── -->
{#if !useLegacyLayout}
	{#each contentSections as section (section.id ?? section.type)}

		<!-- blog posts (filtered by categories) -->
		{#if section.type === 'blog'}
			{@const posts = getSectionPosts(section)}
			{#if posts.length}
				<section class="home-section">
					<div class="home-section-header">
						<h2>{section.title ?? 'Recent Posts'}</h2>
						<a href="/blog" aria-label="All blog posts">All blog posts →</a>
					</div>
					{#if section.description}
						<p class="home-section-desc">{section.description}</p>
					{/if}
					<div class="post-list">
						{#each posts as post, i}
							<a class="post-card{post.cover ? ' has-thumb' : ''}" href={blogPostHref(post.slug)}>
								{#if post.cover}
									{@const lqip = buildLqipStyle(post.cover, imageManifest)}
									<div class="post-card-thumb is-loading" class:lqip-shown={!!lqip} style={lqip}>
										<img {...buildResponsiveAttrs(post.cover, imageManifest, { sizes: postThumbSizes, eager: i === 0, maxWidth: 640 })} alt="" aria-hidden="true" />
									</div>
								{/if}
								<div class="post-card-body">
									<div class="post-card-title">{post.title}</div>
									{#if post.summary}<div class="post-card-summary">{post.summary}</div>{/if}
									<div class="post-card-meta">
										<time datetime={post.date}>{formatDate(post.date)}</time>
										{#if post.status}<span class="status-chip status-{post.status}">{post.status}</span>{/if}
										{#if post.category}<span class="post-card-category">{post.category}</span>{/if}
									</div>
									<div class="post-card-tags">
										{#each (post.tags ?? []).slice(0, 3) as tag}
											<span class="tag">{tag}</span>
										{/each}
									</div>
								</div>
							</a>
						{/each}
					</div>
				</section>
			{/if}

		<!-- portfolio / projects -->
		{:else if section.type === 'projects'}
			{@const items = getSectionPortfolio(section)}
			{#if items.length}
				<section class="home-section">
					<div class="home-section-header">
						<h2>{section.title ?? 'Projects'}</h2>
						<a href="/portfolio" aria-label="All portfolio projects">All portfolio projects →</a>
					</div>
					{#if section.description}
						<p class="home-section-desc">{section.description}</p>
					{/if}
					<div class="portfolio-grid" use:tilt={{ selector: '.portfolio-card' }}>
						{#each items as item}
							<div class="home-card-depth">
							<article class="portfolio-card">
								{#if item.featured}<PortfolioBorderBeam />{/if}
								<a
									href={portfolioHref(item.slug)}
									class="portfolio-card-surface"
									aria-label={`Open ${item.title}`}
								></a>
								<div class="portfolio-card-title">{item.title}</div>
								{#if item.summary}<div class="portfolio-card-summary">{item.summary}</div>{/if}
								{#if item.tags?.length}
									<div class="portfolio-card-tags">
										{#each item.tags.slice(0, 3) as tag}
											<span class="tag" style="padding:3px 10px;font-size:11px">{tag}</span>
										{/each}
									</div>
								{/if}
								{#if item.github || item.demo}
									<div class="portfolio-card-links">
										{#if item.github}
											<a href={item.github} target="_blank" rel="noopener" class="btn-github">
												<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
												GitHub
											</a>
										{/if}
										{#if item.demo}
											<a href={item.demo} target="_blank" rel="noopener" class="btn-demo">Demo</a>
										{/if}
									</div>
								{/if}
							</article>
							</div>
						{/each}
					</div>
				</section>
			{/if}

		<!-- static info/link cards from YAML items -->
		{:else if section.type === 'cards'}
			{#if section.items?.length}
				<section class="home-section">
					<div class="home-section-header">
						<h2>{section.title ?? 'Topics'}</h2>
					</div>
					{#if section.description}
						<p class="home-section-desc">{section.description}</p>
					{/if}
					<div class="home-info-cards">
						{#each section.items as item}
							{#if item.href}
								<div class="home-card-depth">
								<div class="home-info-card home-info-card-link">
									<a
										href={rewriteTaxonomyHref(item.href, config)}
										class="home-info-card-surface"
										aria-label={item.title ?? item.label ?? 'Open card'}
									></a>
									{#if item.icon}<span class="home-info-card-icon">{item.icon}</span>{/if}
									<div class="home-info-card-title">{item.title ?? item.label ?? ''}</div>
									{#if item.description}<p class="home-info-card-desc">{item.description}</p>{/if}
									{#if item.tags?.length}
										<div class="home-info-card-tags">
											{#each item.tags as tag}
												<span class="tag">{tag}</span>
											{/each}
										</div>
									{/if}
									<span class="home-info-card-arrow">→</span>
								</div>
								</div>
							{:else}
								<div class="home-info-card">
									{#if item.icon}<span class="home-info-card-icon">{item.icon}</span>{/if}
									<div class="home-info-card-title">{item.title ?? item.label ?? ''}</div>
									{#if item.description}<p class="home-info-card-desc">{item.description}</p>{/if}
									{#if item.tags?.length}
										<div class="home-info-card-tags">
											{#each item.tags as tag}
												<span class="tag" style="padding:2px 8px;font-size:11px">{tag}</span>
											{/each}
										</div>
									{/if}
								</div>
							{/if}
						{/each}
					</div>
				</section>
			{/if}

		<!-- link list -->
		{:else if section.type === 'links'}
			{#if section.items?.length}
				<section class="home-section home-section-links">
					<div class="home-section-header">
						<h2>{section.title ?? 'Links'}</h2>
					</div>
					{#if section.description}
						<p class="home-section-desc">{section.description}</p>
					{/if}
					<ul class="home-links-list">
						{#each section.items as item}
							<li>
								<a href={item.href ?? '/'} class="home-link-item">
									<div class="home-link-item-label">{item.label ?? item.title ?? ''}</div>
									{#if item.description}<p class="home-link-item-desc">{item.description}</p>{/if}
									<span class="home-link-item-arrow">→</span>
								</a>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

		<!-- thoughts -->
		{:else if section.type === 'thoughts'}
			{@const thoughts = getSectionThoughts(section)}
			{#if thoughts.length}
				<section class="home-section">
					<div class="home-section-header">
						<h2>{section.title ?? 'Thoughts'}</h2>
						<a href="/thoughts" aria-label="All thoughts">All thoughts →</a>
					</div>
					{#if section.description}
						<p class="home-section-desc">{section.description}</p>
					{/if}
					<div class="thoughts-list">
						{#each thoughts as thought}
							<article class="thought-card">
								<p class="thought-body">{thought.body ?? thought.title}</p>
								<div class="thought-meta">
									{#if thought.title}<span class="thought-title">{thought.title}</span>{/if}
									<time class="thought-date" datetime={thought.date}>{formatDate(thought.date)}</time>
								</div>
							</article>
						{/each}
					</div>
				</section>
			{/if}

		<!-- gallery widget -->
		{:else if section.type === 'gallery'}
			<GalleryAlbum {gallery} {imageManifest} title={section.title} description={section.description} />

		<!-- free text / prose -->
		{:else if section.type === 'text'}
			{#if section.body}
				<section class="home-section">
					{#if section.title}
						<div class="home-section-header">
							<h2>{section.title}</h2>
						</div>
					{/if}
					<p class="home-text-body">{section.body}</p>
				</section>
			{/if}
		{/if}

	{/each}

	{#if directory?.items?.length}
		<nav class="site-index" aria-labelledby="site-index-title">
			<div class="site-index-heading">
				<h2 id="site-index-title">{directory.title ?? 'Explore'}</h2>
				<span class="site-index-swipe">Swipe to explore <span aria-hidden="true">→</span></span>
			</div>
			<ul class="site-index-list" role="list">
				{#each directory.items as item}
					{@const key = item.href?.split('/')[1] ?? ''}
					<li>
						<a href={item.href ?? '/'} class="site-index-card">
							<span class="site-index-mark" aria-hidden="true">
								<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">
									<path d={Object.hasOwn(directoryGlyphs, key) ? directoryGlyphs[key] : directoryCompass} />
								</svg>
							</span>
							<span class="site-index-label">{item.label ?? item.title}</span>
							<span class="site-index-arrow" aria-hidden="true">→</span>
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	{/if}

<!-- ── Legacy fallback layout (no homepage.yaml sections) ── -->
{:else}

	{#if bundle?.posts?.length}
		<div class="home-section">
			<div class="home-section-header">
				<h2>Recent Posts</h2>
				<a href="/blog" aria-label="All blog posts">All blog posts →</a>
			</div>
			<div class="post-list">
				{#each bundle.posts.slice(0, 3) as post, i}
					<a class="post-card{post.cover ? ' has-thumb' : ''}" href={blogPostHref(post.slug)}>
						{#if post.cover}
							{@const lqip = buildLqipStyle(post.cover, imageManifest)}
							<div class="post-card-thumb is-loading" class:lqip-shown={!!lqip} style={lqip}>
								<img {...buildResponsiveAttrs(post.cover, imageManifest, { sizes: postThumbSizes, eager: i === 0, maxWidth: 640 })} alt="" aria-hidden="true" />
							</div>
						{/if}
						<div class="post-card-body">
							<div class="post-card-title">{post.title}</div>
							{#if post.summary}<div class="post-card-summary">{post.summary}</div>{/if}
							<div class="post-card-meta">
								<time datetime={post.date}>{formatDate(post.date)}</time>
								{#if post.status}<span class="status-chip status-{post.status}">{post.status}</span>{/if}
								{#if post.category}<span class="post-card-category">{post.category}</span>{/if}
							</div>
							<div class="post-card-tags">
								{#each (post.tags ?? []) as tag}
									<span class="tag">{tag}</span>
								{/each}
							</div>
						</div>
					</a>
				{/each}
			</div>
		</div>
	{/if}

	{#if bundle?.portfolio?.length}
		<div class="home-section">
			<div class="home-section-header">
				<h2>Projects</h2>
				<a href="/portfolio" aria-label="All portfolio projects">All portfolio projects →</a>
			</div>
			<div class="portfolio-grid" use:tilt={{ selector: '.portfolio-card' }}>
				{#each bundle.portfolio.slice(0, 4) as item}
					<div class="home-card-depth">
					<div class="portfolio-card">
						{#if item.featured}<PortfolioBorderBeam />{/if}
						<div class="portfolio-card-title"><a href={portfolioHref(item.slug)}>{item.title}</a></div>
						{#if item.summary}<div class="portfolio-card-summary">{item.summary}</div>{/if}
						{#if item.tags?.length}
							<div class="portfolio-card-tags">
								{#each item.tags.slice(0, 3) as tag}
									<span class="tag" style="padding:2px 8px;font-size:11px">{tag}</span>
								{/each}
							</div>
						{/if}
						{#if item.github || item.demo}
							<div class="portfolio-card-links">
								{#if item.github}<a href={item.github} target="_blank" rel="noopener" class="btn-github">GitHub</a>{/if}
								{#if item.demo}<a href={item.demo} target="_blank" rel="noopener" class="btn-demo">Demo</a>{/if}
							</div>
						{/if}
					</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<GalleryAlbum {gallery} {imageManifest} />

	{#if bundle?.thoughts?.length}
		<div class="home-section">
			<div class="home-section-header">
				<h2>Thoughts</h2>
				<a href="/thoughts" aria-label="All thoughts">All thoughts →</a>
			</div>
			<div class="thoughts-list">
				{#each bundle.thoughts.slice(0, 2) as thought}
					<div class="thought-card">
						<p class="thought-body">{thought.body ?? thought.title}</p>
						<div class="thought-meta">
							{#if thought.title}<span class="thought-title">{thought.title}</span>{/if}
							<time class="thought-date" datetime={thought.date}>{formatDate(thought.date)}</time>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

{/if}


<style>
	.site-index {
		container-type: inline-size;
		min-inline-size: 0;
		margin-block-start: clamp(1rem, 4vw, 2.5rem);
		padding-block-start: 1rem;
		border-block-start: 1px solid var(--hg-rule, var(--border-color));
	}
	.site-index-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.25rem 1rem;
		margin-block-end: 0.75rem;
	}
	.site-index-heading h2 {
		margin: 0;
		color: var(--text-primary);
		font: 600 clamp(1.55rem, 3vw, 2.2rem)/1.1 var(--hg-display, Georgia, serif);
	}
	.site-index-swipe {
		color: var(--text-secondary);
		font-size: 0.75rem;
	}
	.site-index-list {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: min(76%, 14rem);
		gap: 0.7rem;
		margin: 0;
		padding: 0.25rem 0.25rem 0.6rem;
		list-style: none;
		overflow-x: auto;
		scroll-snap-type: inline proximity;
		scroll-padding-inline: 0.25rem;
		scrollbar-width: thin;
	}
	.site-index-list li { display: flex; min-width: 0; scroll-snap-align: start; }
	.site-index-card {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: 0.65rem;
		align-items: center;
		inline-size: 100%;
		min-block-size: 4.6rem;
		padding: 0.75rem;
		border: 1px solid var(--hg-rule, var(--border-color));
		border-radius: 1.5rem 0.55rem;
		background: var(--hg-sheen, none), var(--raksara-glass-strong, var(--bg-card));
		box-shadow: var(--hg-rim, none);
		color: var(--text-primary);
		text-decoration: none;
		transition: border-color 180ms var(--hg-ease, ease);
	}
	.site-index-list li:nth-child(even) .site-index-card { border-radius: 0.55rem 1.5rem; }
	.site-index-card::before {
		content: '';
		position: absolute;
		inset: 0 0 0 auto;
		inline-size: min(50%, 7rem);
		z-index: -1;
		background: radial-gradient(ellipse at right bottom, var(--hg-brass, var(--accent)), transparent 76%);
		mask: var(--hg-kawung, none) right bottom / 34px repeat;
		opacity: 0.26;
		pointer-events: none;
	}
	.site-index-mark {
		display: grid;
		place-items: center;
		inline-size: 2rem;
		block-size: 2rem;
		border: 1px solid var(--hg-rule, var(--border-color));
		border-radius: 50%;
		background: var(--hg-tint, transparent);
		color: var(--hg-accent-text, var(--text-primary));
	}
	.site-index-label {
		font-weight: 650;
		font-size: 0.875rem;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.site-index-arrow { color: var(--hg-accent-text, var(--text-primary)); }
	.site-index-card:hover, .site-index-card:focus-visible {
		border-color: var(--hg-accent-text, var(--text-primary));
	}
	.site-index-card:focus-visible {
		outline: 2px solid var(--text-primary);
		outline-offset: -4px;
	}
	@container (min-width: 36rem) {
		.site-index-list {
			grid-auto-flow: row;
			grid-auto-columns: auto;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			overflow-x: visible;
		}
		.site-index-swipe { display: none; }
	}
	@media (prefers-reduced-motion: reduce) {
		.site-index-card { transition: none; }
	}
	.home-links-list { list-style:none; margin:0; padding:0; }
	.home-links-list li { display:flex; }
	.home-links-list .home-link-item { width:100%; }
	/* Keep the portrait and atmosphere; make the introduction easier to read. */
	.home-hero.dot-hero .home-hero-eyebrow,
	.home-hero.dot-hero .home-btn-secondary { color: var(--accent-hover); }
	.home-hero.dot-hero .home-hero-subtitle {
		font-size: clamp(1.125rem, 1.5vw, 1.3rem);
		line-height: 1.6;
		color: var(--text-primary);
		text-wrap: pretty;
	}
	.home-hero.dot-hero .home-hero-description {
		font-size: 1rem;
		line-height: 1.75;
		color: var(--text-secondary);
		text-shadow: none;
	}
	/* Keep a stable landing strip above the actions, even before Aksa loads. */
	.home-hero.with-companion .home-hero-work + .home-hero-actions { margin-top: 84px; }
	.home-hero-work {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		margin-top: 0.75rem;
	}
	.home-hero-work a {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		font-size: 0.9375rem;
		gap: 0.25rem;
		color: var(--text-primary);
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	.home-hero-work a:hover { color: var(--accent-hover); }
	.home-hero.dot-hero .home-btn {
		min-height: 44px;
		white-space: normal;
		line-height: 1.4;
	}
	.home-hero a:focus-visible {
		outline: 2px solid var(--text-primary);
		outline-offset: 4px;
	}
</style>

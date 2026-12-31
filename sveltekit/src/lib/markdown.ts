/**
 * Raksara SvelteKit Markdown Pipeline
 *
 * Renders Markdown plus Raksara custom components for the SvelteKit app.
 * Client-side only — import inside onMount / browser guards.
 *
 * Flow:
 *   1. Protect fenced code blocks from custom preprocessors
 *   2. Preprocess custom elements: file, toc, panel, container, chip, grid, progress
 *   3. Run marked.js with custom renderers (images, headings, links, code)
 *   4. Inject custom elements back into rendered HTML
 *   5. Post-process: sortable tables, hljs, chart.js, mermaid
 */

import type { ImageManifest, BlogDirs, SiteConfig } from './types';
import { rewriteTaxonomyHref } from './taxonomy.js';
import { buildResponsiveAttrs, buildLqipStyle, responsiveAttrsToString } from './responsive-image';
import { assetUrl, formatDate } from './utils';
import { containDialog, popupDuration, popupEase } from './popup-motion';
import { preprocessTabContainers, injectTabContainers, initTabContainers, type TabGroup } from './tab-container';

// ── Helpers ────────────────────────────────────────────

export function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugifyHeading(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

export function resolveContentLink(href: string, config?: SiteConfig): string {
  href = rewriteTaxonomyHref(href, config);
  if (
    !href ||
    href.startsWith('http://') ||
    href.startsWith('https://') ||
    href.startsWith('mailto:') ||
    href.startsWith('#') ||
    href.startsWith('/blog/post/') ||
    href.startsWith('/portfolio/') ||
    href.startsWith('/tag/') ||
    href.startsWith('/category/')
  )
    return href;

  const blogMatch = href.match(/^\/?(content\/)?blog\/(.+?)(?:#(.+))?$/);
  if (blogMatch) {
    const slug = blogMatch[2].replace(/\.md$/, '');
    return `/blog/post/${slug}${blogMatch[3] ? '#' + blogMatch[3] : ''}`;
  }
  const portfolioMatch = href.match(/^\/?(content\/)?portfolio\/(.+?)(?:#(.+))?$/);
  if (portfolioMatch) {
    const slug = portfolioMatch[2].replace(/\.md$/, '');
    return `/portfolio/${slug}${portfolioMatch[3] ? '#' + portfolioMatch[3] : ''}`;
  }
  const pageMatch = href.match(/^\/?(content\/)?pages\/(.+?)(?:#(.+))?$/);
  if (pageMatch) {
    const slug = pageMatch[2].replace(/\.md$/, '');
    return `/${slug}${pageMatch[3] ? '#' + pageMatch[3] : ''}`;
  }
  return href;
}

/** Bare URLs become readable labels; authored labels and remote privacy stay intact. */
export function readableLinkLabel(href: string, text: string, context?: RenderOptions['context'], config?: SiteConfig): string {
  if (text && text !== href && text !== escapeHtml(href)) return text;
  const resolved = resolveContentLink(href, config);
  const path = resolved.split(/[?#]/)[0].replace(/\/$/, '');
  const post = context?.posts?.find(item => path === `/blog/post/${item.slug}`);
  const project = context?.portfolioItems?.find(item => path === `/portfolio/${item.slug}`);
  if (post || project) return escapeHtml((post || project)!.title);
  if (href.startsWith('mailto:')) return escapeHtml(href.slice(7).split('?')[0]);
  try {
    const url = new URL(resolved, 'https://local.invalid');
    if (!['http:', 'https:'].includes(url.protocol)) return escapeHtml(href);
    const segment = url.pathname.split('/').filter(Boolean).pop() || '';
    const label = decodeURIComponent(segment).replace(/\.(?:html?|md)$/i, '').replace(/[-_]+/g, ' ').trim();
    const host = url.hostname.replace(/^www\./, '');
    return escapeHtml(host === 'local.invalid' ? label || href : label ? `${label} · ${host}` : host);
  } catch {
    return escapeHtml(href);
  }
}

function linkSiteIcon(href: string): string {
  // Keep external links on the built-in globe icon to avoid cross-origin
  // /favicon.ico 404s and Cross-Origin-Resource-Policy console errors.
  const favicon = href.startsWith('/') && !href.startsWith('//') ? '/favicon.ico' : '';
  return `<span class="link-site-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>${favicon ? `<img src="${escapeHtml(favicon)}" alt="" decoding="async" referrerpolicy="no-referrer">` : ''}</span>`;
}

// ── Code-block vault (prevents custom preprocessors from touching code) ──

let _codeVault: string[] = [];

function vaultCode(md: string, reset = true): string {
  if (reset) _codeVault = [];
  return md
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1[ \t]*$/gm, (m) => {
      _codeVault.push(m);
      return `\x02RAKSARA_CB_${_codeVault.length - 1}\x03`;
    })
    .replace(/`[^`\n]+`/g, (m) => {
      _codeVault.push(m);
      return `\x02RAKSARA_CB_${_codeVault.length - 1}\x03`;
    });
}

function restoreCode(s: string): string {
  return s.replace(/\x02RAKSARA_CB_(\d+)\x03/g, (_, i) => _codeVault[parseInt(i)] ?? '');
}

// ── File Attachments ───────────────────────────────────

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

function getFileIconLabel(ext: string): { category: string; label: string } {
  const e = (ext || '').toLowerCase();
  const labelMap: Record<string, string> = {
    pdf: 'PDF', doc: 'DOC', docx: 'DOC', xls: 'XLS', xlsx: 'XLS', ppt: 'PPT', pptx: 'PPT',
    zip: 'ZIP', rar: 'RAR', gz: 'GZ', tar: 'TAR', '7z': '7Z',
    jpg: 'JPG', jpeg: 'JPG', png: 'PNG', gif: 'GIF', svg: 'SVG', webp: 'WEBP',
    mp4: 'MP4', mov: 'MOV', mkv: 'MKV', webm: 'WEBM',
    mp3: 'MP3', wav: 'WAV', ogg: 'OGG', flac: 'FLAC',
    md: 'MD', txt: 'TXT', log: 'LOG',
    js: 'JS', ts: 'TS', py: 'PY', java: 'JAVA', go: 'GO', rs: 'RS',
    html: 'HTML', css: 'CSS', json: 'JSON', yml: 'YAML', yaml: 'YAML', sql: 'SQL',
  };
  const catMap: Record<string, string> = {
    pdf: 'pdf', doc: 'doc', docx: 'doc', xls: 'xls', xlsx: 'xls', ppt: 'ppt', pptx: 'ppt',
    zip: 'zip', rar: 'zip', gz: 'zip', tar: 'zip', '7z': 'zip',
    jpg: 'img', jpeg: 'img', png: 'img', gif: 'img', svg: 'img', webp: 'img',
    mp4: 'video', mov: 'video', mkv: 'video', webm: 'video',
    mp3: 'audio', wav: 'audio', ogg: 'audio', flac: 'audio',
  };
  return { category: catMap[e] ?? 'file', label: labelMap[e] ?? (e.toUpperCase().slice(0, 5) || 'FILE') };
}

function renderFileAttachment(filePath: string, displayName: string | null): string {
  const filename = displayName || filePath.split('/').pop() || filePath;
  const dotIdx = filename.lastIndexOf('.');
  const ext = dotIdx >= 0 ? filename.slice(dotIdx + 1).toLowerCase() : '';
  const { category, label } = getFileIconLabel(ext);
  const fs = label.length > 3 ? '7' : '9';
  const icon = `<svg width="44" height="52" viewBox="0 0 44 52" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="0.75" y="0.75" width="42.5" height="50.5" rx="5.25" fill="var(--bg-card)" stroke="var(--border-color)" stroke-width="1.5"/><path d="M27 1 L43 17 L27 17 Z" fill="var(--file-fold-color)" opacity="0.45"/><path d="M27 1 L27 17 L43 17" stroke="var(--border-color)" stroke-width="1.5" fill="none" stroke-linejoin="round"/><text x="22" y="37" text-anchor="middle" fill="var(--file-label-color)" font-weight="700" font-size="${fs}" font-family="system-ui,sans-serif" letter-spacing="0.8">${escapeHtml(label)}</text></svg>`;
  const href = filePath.startsWith('http') ? filePath : `/${filePath.replace(/^\//, '')}`;
  return `<div class="file-attachment-block"><a class="file-attachment" href="${escapeHtml(href)}" download data-ext="${escapeHtml(ext)}" data-category="${escapeHtml(category)}"><div class="file-attachment-icon">${icon}</div><div class="file-attachment-info"><span class="file-attachment-name">${escapeHtml(filename)}</span><span class="file-attachment-meta"><span class="file-attachment-badge">${escapeHtml(label)}</span><span class="file-attachment-size" data-size-url="${escapeHtml(href)}"></span></span></div><div class="file-attachment-dl"><svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M8 2v8.5M4.5 7.5l3.5 4 3.5-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 13.5h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></div></a></div>`;
}

function preprocessFileAttachments(md: string): string {
  return md.replace(/::file\[([^\]\n]+)\]/g, (_match, inner: string) => {
    const nameMatch = inner.match(/^(.*?)\s+"([^"]+)"$/);
    const filePath = (nameMatch ? nameMatch[1] : inner).trim();
    const displayName = nameMatch ? nameMatch[2] : null;
    if (!filePath) return _match;
    return renderFileAttachment(filePath, displayName);
  });
}

// ── Component Lists ───────────────────────────────────

let _componentStorage: string[] = [];
let _chaptersStorage: string[] = [];
let _cardsStorage: string[] = [];
let _carouselStorage: string[] = [];

function preprocessComponents(md: string): string {
  return md.replace(/::component\s*\(\s*([^)]+?)\s*\)/g, (_m, pathArg: string) => {
    _componentStorage.push(pathArg.trim());
    return `[[RAKSARA_COMPONENT:${_componentStorage.length - 1}]]`;
  });
}

function injectComponents(
  html: string,
  entries: Array<{ title?: string; slug?: string; path?: string; summary?: string; description?: string; icon?: string; status?: string }> = []
): string {
  if (_componentStorage.length === 0) return html;
  return html.replace(/(?:<p>)?\[\[RAKSARA_COMPONENT:(\d+)\]\](?:<\/p>)?/g, (_match, indexStr) => {
    const pathArg = _componentStorage[parseInt(indexStr, 10)] ?? '';
    const prefix = `content/${pathArg.replace(/^\/|\/$/g, '')}/`;
    const matching = entries.filter((entry) => entry.path?.startsWith(prefix));
    if (!matching.length) return '';
    const listId = `cl-${Math.random().toString(36).slice(2, 10)}`;
    const cards = matching
      .map((entry, index) => {
        const title = escapeHtml(entry.title || 'Untitled');
        const desc = escapeHtml(entry.summary || entry.description || '');
        const status = entry.status?.toLowerCase() === 'available' ? '' : (entry.status || '');
        const statusClass = status ? ` status-${status.toLowerCase().replace(/\s+/g, '-')}` : '';
        const href = `/${entry.slug || ''}`;
        return `<a href="${escapeHtml(href)}" class="component-card glass" data-title="${escapeHtml((entry.title || '').toLowerCase())}" data-desc="${escapeHtml((entry.summary || entry.description || '').toLowerCase())}">
          <div class="component-card-kicker"><span class="component-card-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>${status ? `<span class="component-card-status${escapeHtml(statusClass)}">${escapeHtml(status)}</span>` : ''}</div>
          <div class="component-card-header"><span class="component-card-title">${title}</span></div>
          ${desc ? `<p class="component-card-desc">${desc}</p>` : ''}
          <span class="component-card-arrow" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></span>
        </a>`;
      })
      .join('');
    return `<div class="component-list-wrap"><div class="component-list-search-wrap"><svg class="component-list-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5" stroke-linecap="round"/></svg><input class="component-list-search" type="search" placeholder="Find a component..." aria-label="Filter components" data-list="${listId}"></div><div class="component-list" id="${listId}">${cards}</div></div>`;
  });
}

// ── Content Cards & Carousels ─────────────────────────

type ContentEntry = {
  title?: string; slug?: string; path?: string; section?: string;
  summary?: string; description?: string; cover?: string; date?: string;
};

function resolveEntryHref(entry: ContentEntry): string {
  const slug = entry.slug || '';
  if (entry.section === 'blog' || entry.path?.startsWith('content/blog/')) return `/blog/post/${slug}/`;
  if (entry.section === 'portfolio' || entry.path?.startsWith('content/portfolio/')) return `/portfolio/${slug}/`;
  return `/${slug}/`;
}

function resolveSectionHref(pathArg: string): string {
  const clean = pathArg.replace(/^\/|\/$/g, '');
  if (clean === 'blog' || clean.startsWith('blog/')) return '/blog/';
  if (clean === 'portfolio' || clean.startsWith('portfolio/')) return '/portfolio/';
  return `/${clean}/`;
}

function sortEntriesByDate(entries: ContentEntry[]): ContentEntry[] {
  return [...entries].sort((a, b) => {
    const da = (a as Record<string, string>)['updated'] || (a as Record<string, string>)['modified'] || a.date || '';
    const db = (b as Record<string, string>)['updated'] || (b as Record<string, string>)['modified'] || b.date || '';
    return db.localeCompare(da);
  });
}

function buildContentImageHtml(entry: ContentEntry, manifest: ImageManifest | undefined, sizes: string, cls: string): string {
  const cover = entry.cover;
  if (!cover) return '';
  const title = escapeHtml(entry.title || '');
  const lqipStyle = manifest ? buildLqipStyle(cover, manifest) : undefined;
  const imgAttrs = responsiveAttrsToString(buildResponsiveAttrs(cover, manifest ?? null, { sizes, maxWidth: 640 }));
  const lqipClass = lqipStyle ? ' lqip-shown' : '';
  const styleAttr = lqipStyle ? ` style="${escapeHtml(lqipStyle)}"` : '';
  return `<div class="${cls} is-loading${lqipClass}"${styleAttr}><img ${imgAttrs} alt="${title}" /></div>`;
}

function resolveCardEntries(context: RenderOptions['context'], pathArg: string): ContentEntry[] {
  const prefix = `content/${pathArg.replace(/^\/|\/$/g, '')}/`;
  const all: ContentEntry[] = [
    ...((context?.posts ?? []) as ContentEntry[]),
    ...((context?.portfolioItems ?? []) as ContentEntry[]),
  ];
  return sortEntriesByDate(all.filter((e) => e.path?.startsWith(prefix)));
}

// ::cards ─────────────────────────────────────────────

function preprocessCards(md: string): string {
  return md.replace(/::cards\s*\(\s*([^,)]+?)(?:\s*,\s*(\d+))?\s*\)/g, (_m, pathArg: string, limitArg?: string) => {
    _cardsStorage.push(JSON.stringify({ path: pathArg.trim(), limit: limitArg ? parseInt(limitArg, 10) : null }));
    return `[[RAKSARA_CARDS:${_cardsStorage.length - 1}]]`;
  });
}

function injectCards(html: string, context: RenderOptions['context'], imageManifest?: ImageManifest): string {
  if (_cardsStorage.length === 0) return html;
  return html.replace(/(?:<p>)?\[\[RAKSARA_CARDS:(\d+)\]\](?:<\/p>)?/g, (_match, indexStr) => {
    const stored = JSON.parse(_cardsStorage[parseInt(indexStr, 10)] ?? '{}') as { path?: string; limit?: number | null };
    const pathArg = stored.path ?? '';
    const limit = stored.limit ?? null;
    const all = resolveCardEntries(context, pathArg);
    if (!all.length) return '';
    const showMore = limit !== null && all.length > limit;
    const visible = limit !== null ? all.slice(0, limit) : all;
    const sizes = '(max-width: 640px) calc(100vw - 3rem), (max-width: 1024px) calc(50vw - 2rem), calc(33vw - 2rem)';
    const cards = visible.map((entry) => {
      const href = escapeHtml(resolveEntryHref(entry));
      const title = escapeHtml(entry.title || 'Untitled');
      const desc = escapeHtml(entry.summary || entry.description || '');
      const date = entry.date ? escapeHtml(formatDate(entry.date)) : '';
      const imgHtml = buildContentImageHtml(entry, imageManifest, sizes, 'content-card-img');
      return `<a href="${href}" class="content-card">${imgHtml}<div class="content-card-body"><div class="content-card-title">${title}</div>${desc ? `<p class="content-card-desc">${desc}</p>` : ''}${date ? `<time class="content-card-date" datetime="${escapeHtml(entry.date || '')}">${date}</time>` : ''}</div></a>`;
    }).join('');
    const sectionHref = escapeHtml(resolveSectionHref(pathArg));
    const moreHtml = showMore ? `<div class="content-cards-more"><a href="${sectionHref}" class="content-cards-more-btn">Show more →</a></div>` : '';
    return `<div class="content-cards-grid">${cards}</div>${moreHtml}`;
  });
}

// ::carousels ─────────────────────────────────────────

function preprocessCarousels(md: string): string {
  return md.replace(/::carousels?\s*\(\s*([^,)]+?)(?:\s*,\s*(\d+))?\s*\)/g, (_m, pathArg: string, limitArg?: string) => {
    _carouselStorage.push(JSON.stringify({ path: pathArg.trim(), limit: limitArg ? parseInt(limitArg, 10) : null }));
    return `[[RAKSARA_CAROUSEL:${_carouselStorage.length - 1}]]`;
  });
}

function injectCarousels(html: string, context: RenderOptions['context'], imageManifest?: ImageManifest): string {
  if (_carouselStorage.length === 0) return html;
  return html.replace(/(?:<p>)?\[\[RAKSARA_CAROUSEL:(\d+)\]\](?:<\/p>)?/g, (_match, indexStr) => {
    const stored = JSON.parse(_carouselStorage[parseInt(indexStr, 10)] ?? '{}') as { path?: string; limit?: number | null };
    const pathArg = stored.path ?? '';
    const limit = stored.limit ?? null;
    const all = resolveCardEntries(context, pathArg);
    if (!all.length) return '';
    const showMore = limit !== null && all.length > limit;
    const visible = limit !== null ? all.slice(0, limit) : all;
    const carouselId = `carousel-${Math.random().toString(36).slice(2, 9)}`;
    const imgSizes = '(max-width: 640px) 85vw, 62vw';
    const slides = visible.map((entry) => {
      const href = escapeHtml(resolveEntryHref(entry));
      const title = escapeHtml(entry.title || 'Untitled');
      const desc = escapeHtml(entry.summary || entry.description || '');
      const date = entry.date ? escapeHtml(formatDate(entry.date)) : '';
      const imgHtml = buildContentImageHtml(entry, imageManifest, imgSizes, 'content-carousel-img');
      const noImgClass = entry.cover ? '' : ' no-image';
      return `<a class="content-carousel-slide${noImgClass}" href="${href}">${imgHtml}<div class="content-carousel-body"><div class="content-carousel-title">${title}</div>${desc ? `<p class="content-carousel-desc">${desc}</p>` : ''}${date ? `<time class="content-carousel-date" datetime="${escapeHtml(entry.date || '')}">${date}</time>` : ''}</div></a>`;
    }).join('');
    const sectionHref = escapeHtml(resolveSectionHref(pathArg));
    const moreHtml = showMore ? `<div class="content-carousel-more"><a href="${sectionHref}" class="content-cards-more-btn">Show more →</a></div>` : '';
    return `<div class="content-carousel" id="${carouselId}" role="region" aria-label="Content carousel" tabindex="0"><div class="content-carousel-stage"><div class="content-carousel-viewport"><div class="content-carousel-track">${slides}</div></div><button class="content-carousel-btn content-carousel-prev" aria-label="Previous slide"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></button><button class="content-carousel-btn content-carousel-next" aria-label="Next slide"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></button></div><p class="carousel-status" aria-live="polite" aria-atomic="true">1 / ${visible.length}</p>${moreHtml}</div>`;
  });
}

// ── Chapters Tables ───────────────────────────────────

function preprocessChapters(md: string): string {
  return md.replace(/::chapters\s*\(\s*([^)]+?)\s*\)/g, (_m, pathArg: string) => {
    _chaptersStorage.push(pathArg.trim());
    return `[[RAKSARA_CHAPTERS:${_chaptersStorage.length - 1}]]`;
  });
}

function normalizeChapterDir(pathArg: string): string {
  return pathArg
    .replace(/^#?\//, '')
    .replace(/^blog\//, '')
    .replace(/^content\/blog\//, '')
    .replace(/\/$/, '');
}

function injectChapters(
  html: string,
  context: RenderOptions['context'] = {}
): string {
  if (_chaptersStorage.length === 0) return html;
  return html.replace(/(?:<p>)?\[\[RAKSARA_CHAPTERS:(\d+)\]\](?:<\/p>)?/g, (_match, indexStr) => {
    const dir = normalizeChapterDir(_chaptersStorage[parseInt(indexStr, 10)] ?? '');
    const posts = context.posts ?? [];
    const blogDirs = context.blogDirs ?? {};
    const entry = blogDirs[dir];
    const subdirs = entry?.subdirs ?? [];
    const sortByChapterDate = (items: typeof posts) =>
      [...items].sort((a, b) => {
        const ca = parseInt(String(a.chapter ?? '')) || 0;
        const cb = parseInt(String(b.chapter ?? '')) || 0;
        return ca !== cb ? ca - cb : (a.date || '').localeCompare(b.date || '');
      });
    const directPosts = sortByChapterDate(posts.filter((post) => post.dir === dir));

    const iconDir = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 4.5A1.5 1.5 0 013.5 3h3.586a1.5 1.5 0 011.06.44l.708.707A.5.5 0 009.207 4.3H12.5A1.5 1.5 0 0114 5.8V12a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 012 12V4.5z" stroke="currentColor" stroke-width="1.2"/></svg>';
    const iconPage = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M4 2h5l3 3v9H4V2z" stroke="currentColor" stroke-width="1.2"/><path d="M9 2v3h3" stroke="currentColor" stroke-width="1.2"/></svg>';
    const iconChevron = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" class="chapters-chevron" aria-hidden="true"><path d="M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    let rows = '';
    for (const subdir of subdirs) {
      const subPath = `${dir}/${subdir}`;
      const subEntry = blogDirs[subPath];
      const childPosts = sortByChapterDate(posts.filter((post) => post.dir === subPath));
      const childCount = subEntry?.posts?.length ?? childPosts.length;
      const dirId = `chapters-${Math.random().toString(36).slice(2, 8)}`;
      rows += `<tr class="chapters-row chapters-row-dir" data-dir-id="${dirId}" data-expanded="false">
        <td class="chapters-cell-title"><span class="chapters-dir-toggle">${iconChevron}</span><span class="chapters-dir-name">${escapeHtml(subdir.replace(/-{2,}/g, ' – ').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))}</span>${childCount ? `<span class="chapters-dir-badge">${childCount}</span>` : ''}</td>
        <td class="chapters-cell-date">—</td>
        <td class="chapters-cell-type chapters-type-dir" title="Directory">${iconDir}</td>
      </tr>`;
      for (const post of childPosts) {
        rows += `<tr class="chapters-row chapters-row-child" data-parent-dir="${dirId}" data-slug="${escapeHtml(post.slug)}" hidden>
          <td class="chapters-cell-title chapters-cell-indented">${escapeHtml(post.title)}</td>
          <td class="chapters-cell-date"><time datetime="${escapeHtml(post.date)}">${escapeHtml(formatDate(post.date))}</time></td>
          <td class="chapters-cell-type chapters-type-page" title="Page">${iconPage}</td>
        </tr>`;
      }
    }

    for (const post of directPosts) {
      rows += `<tr class="chapters-row chapters-row-page" data-slug="${escapeHtml(post.slug)}">
        <td class="chapters-cell-title">${escapeHtml(post.title)}</td>
        <td class="chapters-cell-date"><time datetime="${escapeHtml(post.date)}">${escapeHtml(formatDate(post.date))}</time></td>
        <td class="chapters-cell-type chapters-type-page" title="Page">${iconPage}</td>
      </tr>`;
    }

    if (!rows) rows = '<tr class="chapters-row"><td class="chapters-cell-empty" colspan="3">No data</td></tr>';
    return `<div class="chapters-block"><table class="chapters-table" role="table" aria-label="Chapter list for ${escapeHtml(dir)}"><thead><tr><th class="chapters-th chapters-th-sortable" data-col="title" data-order="" scope="col">Title</th><th class="chapters-th chapters-th-sortable chapters-th-date" data-col="date" data-order="" scope="col">Date</th><th class="chapters-th chapters-th-type" scope="col">Type</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  });
}

// ── TOC ───────────────────────────────────────────────

let _tocStorage: Array<{ type: string; maxLevel: number }> = [];

function preprocessToc(md: string): string {
  return md.replace(/::toc\s*\(\s*([^)]*)\s*\)/g, (_m, params) => {
    const raw = String(params ?? '').trim();
    let type = 'bullet';
    let maxLevel = 3;
    const typeMatch = raw.match(/(?:^|,)\s*type\s*=\s*(\w+)/i);
    const levelMatch = raw.match(/(?:^|,)\s*level\s*=\s*(\d+)/i);
    if (typeMatch || levelMatch) {
      if (typeMatch) type = typeMatch[1].toLowerCase();
      if (levelMatch) maxLevel = parseInt(levelMatch[1], 10);
    } else if (raw) {
      const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
      if (parts[0]) type = parts[0].toLowerCase();
      if (parts[1]) maxLevel = parseInt(parts[1], 10);
    }
    if (type !== 'bullet' && type !== 'number') type = 'bullet';
    if (!Number.isFinite(maxLevel)) maxLevel = 3;
    maxLevel = Math.min(6, Math.max(1, maxLevel));
    _tocStorage.push({ type, maxLevel });
    return `[[RAKSARA_TOC:${_tocStorage.length - 1}]]`;
  });
}

type TocHeading = { level: number; id: string; text: string };
type TocNode = TocHeading & { children: TocNode[] };

function renderTocTree(headings: TocHeading[], tag: 'ol' | 'ul'): string {
  const roots: TocNode[] = [];
  const parents: TocNode[] = [];
  for (const heading of headings) {
    while (parents.length && parents[parents.length - 1].level >= heading.level) parents.pop();
    const node: TocNode = { ...heading, children: [] };
    const siblings = parents.at(-1)?.children ?? roots;
    siblings.push(node);
    parents.push(node);
  }

  function renderItem(node: TocNode): string {
    let branch = '';
    if (node.children.length) {
      branch = `<${tag} class="toc-branch">${node.children.map(renderItem).join('')}</${tag}>`;
    }
    const arrow = '<svg aria-hidden="true" class="toc-marker" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
    return `<li><a href="#${escapeHtml(node.id)}">${arrow}<span>${escapeHtml(node.text)}</span></a>${branch}</li>`;
  }

  return roots.map(renderItem).join('');
}

function injectToc(html: string): string {
  if (!html.includes('[[RAKSARA_TOC:')) return html;
  const headings: TocHeading[] = [];
  const re = /<h([1-6])[^>]*\sid="([^"]*)"[^>]*>([\s\S]*?)<\/h[1-6]>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    headings.push({ level: parseInt(m[1]), id: m[2], text: m[3].replace(/<[^>]+>/g, '').trim() });
  }
  return html.replace(/(?:<p>)?\[\[RAKSARA_TOC:(\d+)\]\](?:<\/p>)?/g, (_match, idxStr) => {
    const idx = parseInt(idxStr);
    const { type, maxLevel } = _tocStorage[idx] ?? { type: 'bullet', maxLevel: 3 };
    const filtered = headings.filter((h) => h.level <= maxLevel);
    if (!filtered.length) return '';
    const tag = type === 'number' ? 'ol' : 'ul';
    const items = renderTocTree(filtered, tag);
    const contentId = `toc-content-${idx}`;
    return `<nav class="toc-block" data-open="true" aria-label="Table of contents"><div class="toc-head"><div class="toc-title">Table of Contents</div><button type="button" class="toc-toggle-btn" data-toc-target="${contentId}" aria-expanded="true" aria-label="Collapse table of contents"><svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3 5.5l5 5 5-5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div><div class="toc-content" id="${contentId}"><div class="toc-content-inner"><${tag} class="toc-list">${items}</${tag}></div></div></nav>`;
  });
}

// ── Panel ──────────────────────────────────────────────

const PANEL_ICONS: Record<string, string> = {
  info: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M8 5.5v4M8 4v0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  note: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 2h10a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" stroke="currentColor" stroke-width="1.2"/><path d="M4 5h8M4 8.5h8M4 12h4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  warning: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 1L1.5 14h13L8 1z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="8" cy="11" r="0.5" fill="currentColor"/><path d="M8 6v3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  error: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  success: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M4 8l2 2 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
let _panelStorage: Array<{ type: string; content: string }> = [];

function preprocessPanels(md: string): string {
  return md.replace(/<panel\s+type=["']?(info|note|warning|error|success)["']?\s*>([\s\S]*?)<\/panel>/gi, (_m, type, inner) => {
    _panelStorage.push({ type: type.toLowerCase(), content: inner.trim() });
    return `[[RAKSARA_PANEL:${_panelStorage.length - 1}]]`;
  });
}

function injectPanels(html: string, markedParse: (s: string) => string): string {
  if (_panelStorage.length === 0) return html;
  return html.replace(/(?:<p>\s*)?\[\[RAKSARA_PANEL:(\d+)\]\](?:\s*<\/p>)?/g, (_m, idxStr) => {
    const { type, content } = _panelStorage[parseInt(idxStr)] ?? { type: 'info', content: '' };
    const body = markedParse(restoreCode(content));
    const icon = PANEL_ICONS[type] ?? PANEL_ICONS.info;
    const titles: Record<string, string> = {
      info: 'Information', note: 'Note', warning: 'Warning', error: 'Error', success: 'Success',
    };
    return `<div class="panel panel-${type}" role="note"><span class="panel-icon" aria-hidden="true">${icon}</span><div class="panel-body"><strong class="panel-title">${titles[type]}</strong>${body}</div></div>`;
  });
}

// ── Container ─────────────────────────────────────────

let _containerStorage: string[] = [];
let _tabStorage: TabGroup[] = [];

function preprocessContainers(md: string): string {
  return md.replace(/<container\s*>([\s\S]*?)<\/container>/gi, (_m, inner) => {
    _containerStorage.push(inner.trim());
    return `[[RAKSARA_CONTAINER:${_containerStorage.length - 1}]]`;
  });
}

function injectContainers(html: string, markedParse: (s: string) => string): string {
  if (_containerStorage.length === 0) return html;
  return html.replace(/(?:<p>\s*)?\[\[RAKSARA_CONTAINER:(\d+)\]\](?:\s*<\/p>)?/g, (_m, idxStr) => {
    const content = markedParse(restoreCode(_containerStorage[parseInt(idxStr)] ?? ''));
    return `<div class="custom-container glass">${content}</div>`;
  });
}

// ── Chip ──────────────────────────────────────────────

const CHIP_ICONS: Record<string, string> = {
  check: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M4 8l2 2 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M8 5.5v4M8 4v0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  warning: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 1L1.5 14h13L8 1z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 6v3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  star: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 2l2 5h5l-4 3 2 5-5-3-5 3 2-5-4-3h5l2-5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  tag: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M2 8L8 2h6a1 1 0 011 1v5a1 1 0 01-1 1H8l-6 6z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="11" cy="5" r="1" fill="currentColor"/></svg>',
  link: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M6 9a3 3 0 103-3M10 7a3 3 0 11-1.5 2.6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  user: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="5" r="3" stroke="currentColor" stroke-width="1.2"/><path d="M2.5 14c0-3 2.5-4.5 5.5-4.5s5.5 1.5 5.5 4.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  code: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M4.5 3L1 8l3.5 5M11.5 3l3.5 5-3.5 5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  external: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M9 2.5h4.5V7M13.5 2.5L7 9M11.5 9.5v3a1 1 0 01-1 1h-7a1 1 0 01-1-1v-7a1 1 0 011-1h3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sparkles: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M6.5 2l1.2 3.3L11 6.5 7.7 7.7 6.5 11 5.3 7.7 2 6.5l3.3-1.2L6.5 2zM12 9.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>',
  coffee: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M2.5 6h9v3.5a3.5 3.5 0 01-3.5 3.5H6a3.5 3.5 0 01-3.5-3.5V6zM11.5 7h1a1.5 1.5 0 010 3h-1M5 2v2M7.5 2v2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  timer: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="9" r="5" stroke="currentColor" stroke-width="1.2"/><path d="M8 9V6.5M6.5 1.5h3M12 4.5l1-1" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  clock: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M8 4.5V8l2.5 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  calendar: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.2"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  rocket: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M9.5 2.5c2-1 4-1 4-1s0 2-1 4L8.5 9.5l-2-2 3-5zM6.5 7.5L4 7l-2 2 2.5.5M8.5 9.5L9 12l-2 2-.5-2.5M4.5 11.5l-2 2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bolt: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M9 1.5L3 9h4.5L7 14.5 13 7H8.5L9 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  book: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3 2.5h7.5A2.5 2.5 0 0113 5v8.5H5.5A2.5 2.5 0 013 11V2.5zM3 11a2.5 2.5 0 012.5-2.5H13" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  heart: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M8 13.5S2 10 2 5.8A3 3 0 018 4.5a3 3 0 016 1.3C14 10 8 13.5 8 13.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  globe: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M2 8h12M8 2c1.7 1.6 2.5 3.6 2.5 6S9.7 12.4 8 14C6.3 12.4 5.5 10.4 5.5 8S6.3 3.6 8 2z" stroke="currentColor" stroke-width="1.2"/></svg>',
  grid: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="2" y="9" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="9" y="9" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.2"/></svg>',
};

let _chipStorage: Array<{ icon: string | null; label: string | null; content: string }> = [];

function preprocessChips(md: string): string {
  return md.replace(/<chip((?:\s+\w+(?:=(?:"[^"]*"|'[^']*'|\S+))?)*)\s*>([\s\S]*?)<\/chip>/gi, (_m, attrsStr, inner) => {
    const iconM = attrsStr.match(/icon=(?:"([^"]*)"|'([^']*)'|(\S+))/);
    const labelM = attrsStr.match(/label=(?:"([^"]*)"|'([^']*)'|(\S+))/);
    const icon = iconM ? (iconM[1] ?? iconM[2] ?? iconM[3] ?? null) : null;
    const label = labelM ? (labelM[1] ?? labelM[2] ?? labelM[3] ?? null) : null;
    _chipStorage.push({ icon, label, content: inner.trim() });
    return `[[RAKSARA_CHIP:${_chipStorage.length - 1}]]`;
  });
}

function injectChips(html: string): string {
  if (_chipStorage.length === 0) return html;
  return html.replace(/\[\[RAKSARA_CHIP:(\d+)\]\]/g, (_m, idxStr) => {
    const { icon, label, content } = _chipStorage[parseInt(idxStr)] ?? { icon: null, label: null, content: '' };
    // Known names → SVG; emoji/symbols → shown as-is; unknown plain words get a
    // neutral dot instead of leaking the icon name into the chip as text.
    const iconHtml = !icon
      ? ''
      : CHIP_ICONS[icon]
        ? `<span class="chip-icon">${CHIP_ICONS[icon]}</span>`
        : /^[a-z][a-z0-9_-]*$/i.test(icon)
          ? `<span class="chip-icon chip-icon-fallback" aria-hidden="true"></span>`
          : `<span class="chip-icon-text">${escapeHtml(icon)}</span>`;
    const labelHtml = label ? `<span class="chip-label">${escapeHtml(label)}</span>` : '';
    return `<span class="chip glass">${iconHtml}${labelHtml}<span class="chip-text">${escapeHtml(content)}</span></span>`;
  });
}

// ── Grid ──────────────────────────────────────────────

let _gridStorage: Array<{ cols: number; gap: string; content: string }> = [];

function preprocessGrid(md: string): string {
  return md.replace(/<grid((?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'|\S+))?)*)\s*>([\s\S]*?)<\/grid>/gi, (_m, attrsStr, inner) => {
    const attrs = parseAttrs(attrsStr);
    const cols = Math.min(4, Math.max(1, parseInt(attrs['cols'] ?? attrs['columns'] ?? attrs['column'] ?? '3', 10) || 3));
    const rawGap = attrs['gap'] ?? '1rem';
    const gap = /^(?:\d+(?:\.\d+)?(?:px|rem|em|%)|0)$/.test(rawGap) ? rawGap : '1rem';
    _gridStorage.push({ cols, gap, content: inner.trim() });
    return `[[RAKSARA_GRID:${_gridStorage.length - 1}]]`;
  });
}

function injectGrid(html: string, markedParse: (s: string) => string): string {
  if (_gridStorage.length === 0) return html;
  return html.replace(/(?:<p>)?\[\[RAKSARA_GRID:(\d+)\]\](?:<\/p>)?/g, (_m, idxStr) => {
    const { cols, gap, content } = _gridStorage[parseInt(idxStr)] ?? { cols: 2, gap: '1rem', content: '' };
    const body = markedParse(restoreCode(content));
    return `<div class="rk-grid" style="--grid-columns:${cols};--grid-gap:${escapeHtml(gap)}">${body}</div>`;
  });
}

// ── Progress ──────────────────────────────────────────

let _progressStorage: Array<{ attrs: Record<string, string>; bars: Array<{ at: number; icon: string; text: string }> }> = [];

const PROGRESS_ICONS: Record<string, string> = {
  fire: '🔥', star: '⭐', check: '✓', flag: '🚩', bolt: '⚡',
  heart: '❤️', trophy: '🏆', target: '🎯', pin: '📌', lock: '🔒',
  rocket: '🚀', gem: '💎', crown: '👑', shield: '🛡️', warning: '⚠️',
};

function parseAttrs(str: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const matches = str.matchAll(/([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g);
  for (const m of matches) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? 'true';
  }
  return attrs;
}

function preprocessProgress(md: string): string {
  const toToken = (attrsStr: string, inner = '') => {
    const attrs = parseAttrs(attrsStr);
    const bars: Array<{ at: number; icon: string; text: string }> = [];
    const barRe = /<bar((?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'|\S+))?)*)\s*>([\s\S]*?)<\/bar>/gi;
    let match: RegExpExecArray | null;
    while ((match = barRe.exec(inner)) !== null) {
      const barAttrs = parseAttrs(match[1]);
      bars.push({ at: parseInt(barAttrs['at'] ?? '0', 10) || 0, icon: barAttrs['icon'] ?? '', text: match[2].trim() });
    }
    _progressStorage.push({ attrs, bars });
    return `\n\n[[RAKSARA_PROGRESS:${_progressStorage.length - 1}]]\n\n`;
  };
  let out = md.replace(/<rk-progress((?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'|\S+))?)*)\s*>([\s\S]*?)<\/rk-progress>/gi, (_m, attrsStr, inner) => toToken(attrsStr, inner));
  out = out.replace(/<rk-progress((?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'|\S+))?)*)\s*\/\s*>/gi, (_m, attrsStr) => toToken(attrsStr));
  out = out.replace(/<progress\s+([^>]*)\/?>/gi, (_m, attrsStr) => {
    const attrs = parseAttrs(attrsStr);
    const value = attrs['value'] ?? attrs['current'] ?? '0';
    return toToken(`current="${value}" total="100" color="${attrs['color'] ?? ''}"`);
  });
  return out;
}

function progressColor(name: string): string {
  const map: Record<string, string> = {
    red: '#ef4444', purple: 'var(--accent)', green: '#22c55e',
    blue: '#3b82f6', white: '#ffffff', yellow: '#eab308', amber: '#b76e00', orange: '#f97316',
  };
  return map[name.toLowerCase()] || escapeHtml(name || 'var(--accent)');
}

function injectProgress(html: string): string {
  if (_progressStorage.length === 0) return html;
  return html.replace(/(?:<p>)?\[\[RAKSARA_PROGRESS:(\d+)\]\](?:<\/p>)?/g, (_m, idxStr) => {
    const { attrs, bars } = _progressStorage[parseInt(idxStr)] ?? { attrs: {}, bars: [] };
    const total = Math.max(1, parseInt(attrs['total'] ?? '100', 10) || 100);
    const current = Math.min(total, Math.max(0, parseInt(attrs['current'] ?? attrs['value'] ?? '0', 10) || 0));
    const pct = (current / total) * 100;
    const color = attrs['color'] ? progressColor(attrs['color']) : 'var(--accent)';
    const borderStyle = attrs['border'] ? ` border-color:${escapeHtml(attrs['border'])};` : '';
    const barsHtml = bars.map((bar) => {
      const barPct = Math.min(100, Math.max(0, (bar.at / total) * 100));
      const iconChar = PROGRESS_ICONS[bar.icon] || (bar.icon ? escapeHtml(bar.icon) : '');
      const marker = iconChar ? `<span class="rk-bar-icon">${iconChar}</span>` : `<span class="rk-bar-dot" style="background:${color}"></span>`;
      const tooltip = bar.text ? `<div class="rk-bar-tooltip">${escapeHtml(bar.text)}</div>` : '';
      return `<div class="rk-bar" style="left:${barPct.toFixed(2)}%">${marker}${tooltip}</div>`;
    }).join('');
    const milestones = bars.filter((bar) => bar.text);
    let details = '';
    if (milestones.length) {
      const entries = milestones.map((bar) => `<li>${bar.at} — ${escapeHtml(bar.text)}</li>`);
      details = `<details class="rk-milestones"><summary>Milestones</summary><ul>${entries.join('')}</ul></details>`;
    }
    return `<div class="rk-progress-wrap"><strong>Progress</strong><div class="rk-progress" style="${borderStyle}" data-pct="${pct.toFixed(2)}"><div class="rk-progress-track"><div class="rk-progress-fill" style="--rk-prog-color:${color}; --rk-prog-target:${pct.toFixed(2)}%" role="progressbar" aria-label="Progress" aria-valuenow="${current}" aria-valuemin="0" aria-valuemax="${total}"></div>${barsHtml}</div></div><div class="rk-progress-label"><span class="rk-progress-current">${current}</span><span class="rk-progress-sep">/</span><span class="rk-progress-total">${total}</span></div>${details}</div>`;
  });
}

// ── Thought Bubbles ───────────────────────────────────

let _thoughtStorage: Array<{ attrs: Record<string, string>; content: string }> = [];

function preprocessThoughts(md: string): string {
  return md.replace(/<thought((?:\s+[\w-]+(?:=(?:"[^"]*"|'[^']*'|\S+))?)*)\s*>([\s\S]*?)<\/thought>/gi, (_m, attrsStr, inner) => {
    _thoughtStorage.push({ attrs: parseAttrs(attrsStr), content: inner.trim() });
    return `[[RAKSARA_THOUGHT:${_thoughtStorage.length - 1}]]`;
  });
}

function injectThoughts(html: string, markedParse: (s: string) => string): string {
  if (_thoughtStorage.length === 0) return html;
  return html.replace(/(?:<p>)?\[\[RAKSARA_THOUGHT:(\d+)\]\](?:<\/p>)?/g, (_m, idxStr) => {
    const { attrs, content } = _thoughtStorage[parseInt(idxStr)] ?? { attrs: {}, content: '' };
    const align = attrs['align'] === 'left' ? 'left' : 'right';
    const author = attrs['author'] ? `<span class="thought-bubble-author">${escapeHtml(attrs['author'])}</span>` : '';
    const logo = attrs['logo']
      ? `<img class="thought-bubble-logo" src="${escapeHtml(assetUrl(attrs['logo']))}" alt="" loading="lazy" decoding="async">`
      : '';
    const attribution = author || logo ? `<div class="thought-bubble-attribution">${logo}${author}</div>` : '';
    return `<blockquote class="thought-bubble thought-bubble-${align}"><span class="thought-bubble-quote">“</span><div class="thought-bubble-body">${markedParse(restoreCode(content))}</div>${attribution}</blockquote>`;
  });
}

// ── Chart.js code blocks ───────────────────────────────

let _chartStorage: string[] = [];

function collectChartBlock(configText: string): string {
  _chartStorage.push(configText);
  return `<div class="rk-chart-container" data-chart-idx="${_chartStorage.length - 1}" data-chart-config="${escapeHtml(configText)}"></div>`;
}

// ── Mermaid code blocks ────────────────────────────────

let _mermaidBlocks: string[] = [];

function collectMermaidBlock(source: string): string {
  _mermaidBlocks.push(source);
  return `<div class="rk-mermaid" data-mermaid-idx="${_mermaidBlocks.length - 1}">${escapeHtml(source)}</div>`;
}

// ── Main renderMarkdown ───────────────────────────────

export interface RenderOptions {
  /** Explicit taxonomy policy for authored local tag/category links. */
  config?: SiteConfig;
  /** Respect newlines as BR (poem mode) */
  breaks?: boolean;
  /** Base path for content assets */
  imageManifest?: ImageManifest;
  /** posts/portfolio/dirs for ::chapters, ::component, ::cards, ::carousels context */
  context?: {
    posts?: Array<{ slug: string; title: string; date: string; dir?: string; chapter?: string | number; type?: string; cover?: string; summary?: string; path?: string; section?: string }>;
    /** Accepts full BlogDirs (from metadata) or a simplified slug-only map — both work */
    blogDirs?: BlogDirs | Record<string, { subdirs: string[]; posts: string[] }>;
    portfolioItems?: Array<{ slug: string; title: string; date: string; cover?: string; summary?: string; path?: string; section?: string }>;
  };
  components?: Array<{ title?: string; slug?: string; path?: string; summary?: string; description?: string; icon?: string; status?: string }>;
}

/**
 * Render markdown to HTML using the full Raksara pipeline.
 * Must be called in the browser (uses dynamic import of marked).
 */
export async function renderMarkdown(md: string, opts: RenderOptions = {}): Promise<string> {
  // Reset per-render storages
  _tocStorage = [];
  _panelStorage = [];
  _containerStorage = [];
  _tabStorage = [];
  _chipStorage = [];
  _gridStorage = [];
  _progressStorage = [];
  _thoughtStorage = [];
  _componentStorage = [];
  _chaptersStorage = [];
  _cardsStorage = [];
  _carouselStorage = [];
  _chartStorage = [];
  _mermaidBlocks = [];

  const { marked, Renderer } = await import('marked');

  const renderer = new Renderer();

  // Images: use responsive srcset when manifest available
  renderer.image = function (token) {
    const href = typeof token === 'object' ? token.href : token;
    const alt = typeof token === 'object' ? token.text ?? '' : '';
    const title = typeof token === 'object' ? token.title ?? '' : '';
    const path = assetUrl(String(href ?? ''));
    if (opts.imageManifest) {
      const attrs = responsiveAttrsToString(buildResponsiveAttrs(path, opts.imageManifest));
      return `<img ${attrs} alt="${escapeHtml(alt)}" title="${escapeHtml(title)}">`; 
    }
    return `<img src="${escapeHtml(path)}" alt="${escapeHtml(alt)}" title="${escapeHtml(title)}" loading="lazy" decoding="async">`;
  };

  // Headings: slugified IDs for anchor links
  renderer.heading = function (token) {
    const text = typeof token === 'object' ? token.text ?? '' : String(token);
    const depth = typeof token === 'object' ? token.depth ?? 1 : 1;
    const id = slugifyHeading(text);
    return `<h${depth} id="${id}">${text}</h${depth}>\n`;
  };

  // Links: resolve content-relative paths + open external in new tab
  renderer.link = function (token) {
    const href = (typeof token === 'object' ? token.href : String(token)) ?? '';
    const title = typeof token === 'object' ? token.title ?? '' : '';
    const text = typeof token === 'object' ? token.text ?? '' : '';
    const resolved = resolveContentLink(href, opts.config);
    const external = resolved.startsWith('http://') || resolved.startsWith('https://');
    if (resolved.startsWith('#')) return `<a href="${escapeHtml(resolved)}">${text || escapeHtml(resolved)}</a>`;
    return `<a class="prose-link" href="${escapeHtml(resolved)}"${title ? ` title="${escapeHtml(title)}"` : ''}${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${linkSiteIcon(resolved)}${readableLinkLabel(href, text, opts.context, opts.config)}${external ? '<span class="link-external" aria-hidden="true">↗</span><span class="link-new-tab"> (opens in a new tab)</span>' : ''}</a>`;
  };

  // Code blocks: chart.js / mermaid / hljs-ready markup
  renderer.code = function (token) {
    const rawCode = typeof token === 'object' ? token.text ?? '' : String(token ?? '');
    const rawLang = typeof token === 'object' ? token.lang ?? '' : '';
    const lang = String(rawLang).trim().split(/\s+/)[0].toLowerCase();

    if (lang === 'chart') return collectChartBlock(rawCode.trim());
    if (lang === 'mermaid') return collectMermaidBlock(rawCode.trim());

    const classAttr = lang ? ` class="language-${escapeHtml(lang)}"` : '';
    return `<pre tabindex="0" aria-label="${lang ? escapeHtml(lang) + ' code' : 'Code block'}"><code${classAttr}>${escapeHtml(rawCode)}</code></pre>\n`;
  };

  marked.use({ renderer, breaks: opts.breaks ?? false, gfm: true });

  // Helper: nested marked.parse for panels/containers/grid
  let nestedDepth = 0;
  const markedParse = (s: string): string => {
    // Bound recursion even if authored text contains a storage placeholder.
    if (nestedDepth >= 16) return marked.parse(s) as string;
    nestedDepth++;
    try { return injectCustomElements(marked.parse(preprocessCustom(vaultCode(s, false))) as string); }
    finally { nestedDepth--; }
  };

  // 1. Vault code blocks
  const vaulted = vaultCode(md);

  // 2. Preprocessors (order matters — file first, then structural, then inline)
  function preprocessCustom(source: string): string {
    return restoreCode(
    preprocessGrid(
      preprocessProgress(
        preprocessChips(
          preprocessContainers(
            preprocessPanels(
              preprocessToc(
                preprocessChapters(
                  preprocessCarousels(
                    preprocessCards(
                      preprocessComponents(
                        preprocessThoughts(
                          preprocessFileAttachments(preprocessTabContainers(source, _tabStorage))
                        )
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
    ).replace(/\[\[RAKSARA_(?:TOC|PANEL|CONTAINER|GRID|PROGRESS|THOUGHT|COMPONENT|CHAPTERS|CARDS|CAROUSEL|TABS):\d+\]\]/g, '\n\n$&\n\n')
    );
  }

  // 3. marked parse
  const rawHtml = marked.parse(preprocessCustom(vaulted)) as string;

  // Resolve stored children too: grids/containers may contain panels and code.
  function injectCustomElements(html: string): string {
    return injectTabContainers(injectGrid(
    injectProgress(
      injectThoughts(
        injectChips(
          injectContainers(
            injectPanels(
              injectCarousels(
                injectCards(
                  injectChapters(
                    injectComponents(
                      injectToc(html),
                      opts.components
                    ),
                    opts.context
                  ),
                  opts.context,
                  opts.imageManifest
                ),
                opts.context,
                opts.imageManifest
              ),
              markedParse
            ),
            markedParse
          )
        ),
        markedParse
      )
    ),
    markedParse
    ), _tabStorage, markedParse, CHIP_ICONS, escapeHtml);
  }

  return injectCustomElements(rawHtml);
}

// ── Post-render DOM init functions ────────────────────
// Call these in onMount after setting innerHTML.

function ensureHighlightStyles(): void {
  if (typeof document === 'undefined') return;
  const isLight = document.documentElement.dataset.theme === 'light';
  const themes: Array<{ id: string; href: string; active: boolean }> = [
    { id: 'hljs-dark', href: '/vendor/hljs/styles/github-dark.min.css', active: !isLight },
    { id: 'hljs-light', href: '/vendor/hljs/styles/github.min.css', active: isLight },
  ];
  for (const { id, href, active } of themes) {
    let link = document.getElementById(id) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href = href;
      link.media = active ? 'all' : 'not all';
      link.disabled = !active;
      document.head.appendChild(link);
    } else {
      link.disabled = !active;
      link.media = active ? 'all' : 'not all';
    }
  }
}

/** Highlight all <code> blocks with hljs (lazy-loads styles and script only when needed). */
export async function initHighlight(container: HTMLElement): Promise<void> {
  const blocks = container.querySelectorAll<HTMLElement>('pre code[class*="language-"]');
  if (!blocks.length) return;
  ensureHighlightStyles();
  try {
    let hljs = (window as unknown as Record<string, unknown>)['hljs'] as { highlightElement: (el: Element) => void; getLanguage?: (lang: string) => unknown; registerLanguage?: (lang: string, def: unknown) => void } | undefined;
    if (!hljs) {
      await loadScriptOnce('/vendor-highlight.min.js').catch(() =>
        loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/highlight.min.js')
      );
      hljs = (window as unknown as Record<string, unknown>)['hljs'] as { highlightElement: (el: Element) => void; getLanguage?: (lang: string) => unknown; registerLanguage?: (lang: string, def: unknown) => void } | undefined;
    }
    if (!hljs) return;
    await Promise.all(Array.from(blocks).map(async (block) => {
      const langClass = Array.from(block.classList).find((cls) => cls.startsWith('language-'));
      const rawLang = langClass ? langClass.slice('language-'.length).toLowerCase() : '';
      const normalized = normalizeHighlightLanguage(rawLang);
      if (normalized && hljs?.getLanguage && !hljs.getLanguage(normalized)) {
        try {
          const mod = await import(/* @vite-ignore */ `/vendor/hljs/es/languages/${normalized}.js`);
          const def = (mod as { default?: unknown }).default ?? mod;
          if (typeof def === 'function') hljs.registerLanguage?.(normalized, def);
        } catch {
          // Leave unsupported languages unhighlighted below.
        }
      }
    }));
    blocks.forEach((block) => {
      try {
        const langClass = Array.from(block.classList).find((cls) => cls.startsWith('language-'));
        const rawLang = langClass ? langClass.slice('language-'.length).toLowerCase() : '';
        const normalized = normalizeHighlightLanguage(rawLang);
        if (langClass && hljs?.getLanguage && !hljs.getLanguage(normalized)) {
          block.classList.remove(langClass);
          block.classList.add('nohighlight');
          return;
        }
        hljs!.highlightElement(block);
      } catch {
        block.classList.add('nohighlight');
      }
    });
  } catch {
    // hljs unavailable — leave raw code
  }
}

function normalizeHighlightLanguage(raw: string): string {
  const lang = String(raw || '').trim().toLowerCase();
  const aliases: Record<string, string> = {
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    shell: 'bash',
    sh: 'bash',
    zsh: 'bash',
    yml: 'yaml',
    md: 'markdown',
    html: 'xml',
    xhtml: 'xml',
    svg: 'xml',
    plist: 'xml',
    cucumber: 'gherkin',
    feature: 'gherkin',
    plaintext: 'plaintext',
    text: 'plaintext',
    plain: 'plaintext',
    txt: 'plaintext',
    log: 'plaintext',
  };
  return aliases[lang] || lang;
}

function appendChartData(container: HTMLElement, data: { labels?: unknown[]; datasets?: { label?: string; data?: unknown[] }[] }) {
  if (!Array.isArray(data.datasets)) return;
  const details = document.createElement('details');
  details.className = 'rk-chart-data';
  const summary = document.createElement('summary');
  summary.textContent = 'Chart data';
  details.append(summary);
  for (const series of data.datasets) {
    if (!Array.isArray(series.data)) continue;
    const list = document.createElement('ul');
    if (series.label) {
      const title = document.createElement('strong');
      title.textContent = series.label;
      details.append(title);
    }
    series.data.forEach((point, index) => {
      const item = document.createElement('li');
      const label = data.labels?.[index] ?? index + 1;
      item.textContent = `${label}: ${JSON.stringify(point)}`;
      list.append(item);
    });
    details.append(list);
  }
  if (details.querySelector('li')) container.append(details);
}

/** Render all rk-chart-container elements with Chart.js (lazy-loads). */
export async function initCharts(container: HTMLElement): Promise<void> {
  // Hidden panels have no measurable width; initialize their charts on first reveal.
  const charts = Array.from(container.querySelectorAll<HTMLElement>('.rk-chart-container'))
    .filter((el) => el.dataset['chartInit'] !== '1' && !el.closest('.rk-tab-panel[hidden]'));
  if (!charts.length) return;
  try {
    let Chart = (window as unknown as Record<string, unknown>)['Chart'] as (new (...a: unknown[]) => unknown) | undefined;
    if (!Chart) {
      await loadScriptOnce('https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js').catch(
        () => loadScriptOnce('/vendor-chart.min.js')
      );
      Chart = (window as unknown as Record<string, unknown>)['Chart'] as (new (...a: unknown[]) => unknown) | undefined;
    }
    if (!Chart) return;

    const ZOOM_STEP = 0.2;
    const ZOOM_MIN = 0.6;
    const ZOOM_MAX = 3;

    function createChartShell(el: HTMLElement) {
      const controls = document.createElement('div');
      controls.className = 'rk-chart-zoom-controls';

      const zoomOut = document.createElement('button');
      zoomOut.className = 'rk-chart-zoom-btn';
      zoomOut.type = 'button';
      zoomOut.textContent = '−';
      zoomOut.setAttribute('aria-label', 'Zoom out chart');

      const zoomIn = document.createElement('button');
      zoomIn.className = 'rk-chart-zoom-btn';
      zoomIn.type = 'button';
      zoomIn.textContent = '+';
      zoomIn.setAttribute('aria-label', 'Zoom in chart');

      const reset = document.createElement('button');
      reset.className = 'rk-chart-zoom-btn';
      reset.type = 'button';
      reset.textContent = 'Reset';
      reset.setAttribute('aria-label', 'Reset chart zoom');

      const zoomLevel = document.createElement('span');
      zoomLevel.className = 'rk-chart-zoom-level';
      zoomLevel.textContent = '100%';

      controls.append(zoomOut, zoomIn, reset, zoomLevel);

      const viewport = document.createElement('div');
      viewport.className = 'rk-chart-viewport';

      const inner = document.createElement('div');
      inner.className = 'rk-chart-inner';

      const canvas = document.createElement('canvas');
      inner.appendChild(canvas);
      viewport.appendChild(inner);

      el.innerHTML = '';
      el.append(controls, viewport);

      let chartInstance: { resize?: (width?: number, height?: number) => void; width?: number; height?: number } | null = null;
      let baseWidth = 900;
      let baseHeight = 520;
      let baseChartWidth = 900;
      let baseChartHeight = 520;
      const CHART_PADDING = 60;

      let zoom = 1;
      const setZoom = (next: number, keepCenter = true) => {
        const clamped = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number(next.toFixed(2))));
        if (clamped === zoom) return;

        const oldZoom = zoom;
        zoom = clamped;

        const centerX = viewport.scrollLeft + viewport.clientWidth / 2;
        const centerY = viewport.scrollTop + viewport.clientHeight / 2;

        const targetChartWidth = Math.max(360, Math.round(baseChartWidth * zoom));
        const targetChartHeight = Math.max(280, Math.round(baseChartHeight * zoom));
        const targetInnerWidth = Math.max(baseWidth, targetChartWidth + CHART_PADDING);
        const targetInnerHeight = Math.max(baseHeight, targetChartHeight + CHART_PADDING);

        inner.style.width = `${targetInnerWidth}px`;
        inner.style.height = `${targetInnerHeight}px`;

        // Force Chart.js to resize the actual drawing surface, not only its container.
        chartInstance?.resize?.(targetChartWidth, targetChartHeight);

        if (keepCenter) {
          requestAnimationFrame(() => {
            const ratio = zoom / oldZoom;
            viewport.scrollLeft = Math.max(0, centerX * ratio - viewport.clientWidth / 2);
            viewport.scrollTop = Math.max(0, centerY * ratio - viewport.clientHeight / 2);
          });
        }

        zoomLevel.textContent = `${Math.round(zoom * 100)}%`;
        zoomOut.disabled = zoom <= ZOOM_MIN;
        zoomIn.disabled = zoom >= ZOOM_MAX;
      };

      zoomOut.addEventListener('click', () => setZoom(zoom - ZOOM_STEP));
      zoomIn.addEventListener('click', () => setZoom(zoom + ZOOM_STEP));
      reset.addEventListener('click', () => {
        setZoom(1);
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
      });

      const initBaseSize = () => {
        baseWidth = Math.max(720, viewport.clientWidth - 40);
        baseHeight = Math.max(420, Math.round(baseWidth * 0.58));
        inner.style.width = `${baseWidth}px`;
        inner.style.height = `${baseHeight}px`;
      };

      const fitChartToViewport = () => {
        const viewportW = Math.max(360, viewport.clientWidth);
        const viewportH = Math.max(280, viewport.clientHeight);
        const sourceW = Math.max(1, chartInstance?.width ?? viewportW);
        const sourceH = Math.max(1, chartInstance?.height ?? viewportH);
        const ratio = sourceW / sourceH;

        const maxW = Math.max(320, viewportW - CHART_PADDING);
        const maxH = Math.max(240, viewportH - CHART_PADDING);

        let fittedW = maxW;
        let fittedH = fittedW / ratio;
        if (fittedH > maxH) {
          fittedH = maxH;
          fittedW = fittedH * ratio;
        }

        baseChartWidth = Math.max(320, Math.round(fittedW));
        baseChartHeight = Math.max(240, Math.round(fittedH));
        baseWidth = Math.max(viewportW, baseChartWidth + CHART_PADDING);
        baseHeight = Math.max(viewportH, baseChartHeight + CHART_PADDING);

        inner.style.width = `${baseWidth}px`;
        inner.style.height = `${baseHeight}px`;
        chartInstance?.resize?.(baseChartWidth, baseChartHeight);
        viewport.scrollLeft = Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2);
        viewport.scrollTop = Math.max(0, (viewport.scrollHeight - viewport.clientHeight) / 2);
      };

      initBaseSize();
      zoomOut.disabled = true;

      return {
        canvas,
        bindChart(instance: { resize?: () => void } | null) {
          chartInstance = instance as { resize?: (width?: number, height?: number) => void; width?: number; height?: number } | null;
          initBaseSize();
          fitChartToViewport();
        },
      };
    }

    // Apply Pusaka typography and concrete ink/grid colours (Chart.js/@kurkle/color
    // does not parse color-mix()) and refresh active charts on dark/light theme toggle.
    const resolveCanvasColor = (css: string, fallback: string): string => {
      if (!css) return fallback;
      const swatch = document.createElement('canvas');
      swatch.width = swatch.height = 1;
      const sctx = swatch.getContext('2d');
      if (!sctx) return fallback;
      sctx.clearRect(0, 0, 1, 1);
      sctx.fillStyle = fallback;
      sctx.fillStyle = css;
      sctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = sctx.getImageData(0, 0, 1, 1).data;
      return `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`;
    };
    const chartLib = Chart as {
      defaults?: {
        color?: string;
        borderColor?: string;
        font?: { family?: string };
        scale?: {
          grid?: { color?: string };
          angleLines?: { color?: string };
          ticks?: { color?: string; backdropColor?: string };
          pointLabels?: { color?: string };
        };
        scales?: Record<string, {
          grid?: { color?: string };
          angleLines?: { color?: string };
          ticks?: { color?: string; backdropColor?: string };
          pointLabels?: { color?: string };
        }>;
      };
      instances?: Record<string, {
        options?: {
          color?: string;
          borderColor?: string;
          plugins?: { legend?: { labels?: { color?: string } } };
          scales?: Record<string, {
            grid?: { color?: string };
            angleLines?: { color?: string };
            ticks?: { color?: string; backdropColor?: string };
            pointLabels?: { color?: string };
          }>;
        };
        update?: (mode?: string) => void;
      }>;
    };
    const syncChartTheme = () => {
      const rootStyle = getComputedStyle(document.documentElement);
      const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
      const ink = resolveCanvasColor(
        rootStyle.getPropertyValue('--text-secondary').trim(),
        isDark ? '#d8cbb3' : '#594833'
      );
      const rule = resolveCanvasColor(
        rootStyle.getPropertyValue('--border-color').trim(),
        isDark ? 'rgba(255,255,255,0.14)' : 'rgba(48,36,25,0.16)'
      );
      const font = rootStyle.getPropertyValue('--font-sans').trim();
      if (chartLib.defaults) {
        chartLib.defaults.color = ink;
        chartLib.defaults.borderColor = rule;
        if (font && chartLib.defaults.font) chartLib.defaults.font.family = font;
        const applyScaleDefaults = (sc?: {
          grid?: { color?: string };
          angleLines?: { color?: string };
          ticks?: { color?: string; backdropColor?: string };
          pointLabels?: { color?: string };
        }) => {
          if (!sc) return;
          if (sc.grid) sc.grid.color = rule;
          if (sc.angleLines) sc.angleLines.color = rule;
          if (sc.ticks) {
            sc.ticks.color = ink;
            sc.ticks.backdropColor = 'transparent';
          }
          if (sc.pointLabels) sc.pointLabels.color = ink;
        };
        applyScaleDefaults(chartLib.defaults.scale);
        if (chartLib.defaults.scales) {
          for (const sc of Object.values(chartLib.defaults.scales)) applyScaleDefaults(sc);
        }
      }
      if (chartLib.instances) {
        for (const inst of Object.values(chartLib.instances)) {
          if (!inst) continue;
          if (inst.options) {
            inst.options.color = ink;
            inst.options.borderColor = rule;
            if (inst.options.plugins?.legend?.labels) {
              inst.options.plugins.legend.labels.color = ink;
            }
            if (inst.options.scales) {
              for (const sc of Object.values(inst.options.scales)) {
                if (!sc) continue;
                if (sc.grid) sc.grid.color = rule;
                if (sc.angleLines) sc.angleLines.color = rule;
                if (sc.ticks) {
                  sc.ticks.color = ink;
                  sc.ticks.backdropColor = 'transparent';
                }
                if (sc.pointLabels) sc.pointLabels.color = ink;
              }
            }
          }
          inst.update?.('none');
        }
      }
    };
    syncChartTheme();
    const win = window as Window & { __raksaraChartThemeBound?: boolean };
    if (!win.__raksaraChartThemeBound) {
      win.__raksaraChartThemeBound = true;
      document.addEventListener('raksara-theme-change', syncChartTheme);
    }

    charts.forEach((el) => {
      el.dataset['chartInit'] = '1';
      const config = decodeURIComponent(el.dataset['chartConfig'] ?? '{}');
      try {
        // Content-authored chart blocks follow legacy Raksara and Chart.js examples:
        // object literals with unquoted keys are supported, not only strict JSON.
        // eslint-disable-next-line no-new-func
        const parsed = new Function('"use strict"; return (' + config + ');')();
        const shell = createChartShell(el);
        const chartConfig = parsed as Record<string, unknown>;

        const options = (chartConfig.options && typeof chartConfig.options === 'object'
          ? chartConfig.options
          : {}) as Record<string, unknown>;
        options['responsive'] = true;
        if (options['maintainAspectRatio'] == null) {
          options['maintainAspectRatio'] = false;
        }
        chartConfig.options = options;

        if (parsed?.data && typeof parsed.data === 'string') {
          fetch(assetUrl(parsed.data))
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then((data) => {
              parsed.data = data;
              appendChartData(el, data);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const chart = new (Chart as any)(shell.canvas, parsed);
              shell.bindChart(chart as { resize?: () => void });
            })
            .catch(() => {
              el.style.display = 'none';
            });
          return;
        }
        if (!parsed?.type || !parsed?.data) {
          el.style.display = 'none';
          return;
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const chart = new (Chart as any)(shell.canvas, parsed);
        appendChartData(el, parsed.data);
        shell.bindChart(chart as { resize?: () => void });
      } catch {
        el.style.display = 'none';
      }
    });
  } catch {
    // Chart.js unavailable
  }
}

let mermaidViewer: { block: HTMLElement; reopen: () => void } | null = null;

/** Open a Mermaid SVG in a modal viewport with zoom and directional panning. */
function openMermaidViewer(block: HTMLElement): void {
  if (mermaidViewer?.block === block) { mermaidViewer.reopen(); return; }
  const renderedSvg = block.querySelector<SVGSVGElement>('svg');
  if (!renderedSvg || document.querySelector('.mermaid-viewer-overlay')) return;
  const svg = renderedSvg;

  const bounds = svg.getBoundingClientRect();
  const viewBox = svg.viewBox?.baseVal;
  const baseWidth = Math.max(viewBox?.width || bounds.width || 800, 1);
  const baseHeight = Math.max(viewBox?.height || bounds.height || 600, 1);
  const originalStyle = svg.getAttribute('style');
  const anchor = document.createComment('mermaid-viewer-anchor');
  svg.before(anchor);

  const overlay = document.createElement('div');
  overlay.className = 'mermaid-viewer-overlay';
  overlay.innerHTML = `
    <div class="mermaid-viewer-scrim" aria-hidden="true"></div>
    <section class="mermaid-viewer-dialog" role="dialog" aria-modal="true" aria-label="Diagram viewer">
      <div class="mermaid-viewer-toolbar">
        <div class="mermaid-viewer-title">Diagram viewer</div>
        <div class="mermaid-viewer-controls" aria-label="Diagram controls">
          <button type="button" data-action="zoom-out" aria-label="Zoom out" title="Zoom out">−</button>
          <span class="mermaid-viewer-scale" aria-live="polite">100%</span>
          <button type="button" data-action="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>
          <button type="button" data-action="reset" aria-label="Reset zoom and position" title="Reset">Reset</button>
          <span class="mermaid-viewer-divider" aria-hidden="true"></span>
          <button type="button" data-pan="left" aria-label="Pan left" title="Pan left">←</button>
          <button type="button" data-pan="up" aria-label="Pan up" title="Pan up">↑</button>
          <button type="button" data-pan="down" aria-label="Pan down" title="Pan down">↓</button>
          <button type="button" data-pan="right" aria-label="Pan right" title="Pan right">→</button>
          <button type="button" class="mermaid-viewer-close" data-action="close" aria-label="Close diagram viewer" title="Close">×</button>
        </div>
      </div>
      <div class="mermaid-viewer-viewport" tabindex="0" aria-label="Scrollable diagram">
        <div class="mermaid-viewer-canvas"></div>
      </div>
    </section>
  `;

  document.body.appendChild(overlay);
  document.body.classList.add('mermaid-viewer-open');

  const viewport = overlay.querySelector<HTMLElement>('.mermaid-viewer-viewport');
  const canvas = overlay.querySelector<HTMLElement>('.mermaid-viewer-canvas');
  const scaleLabel = overlay.querySelector<HTMLElement>('.mermaid-viewer-scale');
  const closeButton = overlay.querySelector<HTMLButtonElement>('[data-action="close"]');
  if (!viewport || !canvas || !scaleLabel || !closeButton) {
    overlay.remove();
    document.body.classList.remove('mermaid-viewer-open');
    anchor.replaceWith(svg);
    return;
  }

  canvas.appendChild(svg);
  let scale = 1;

  const setScale = (next: number, preserveCenter = true) => {
    const oldScrollWidth = Math.max(viewport.scrollWidth, 1);
    const oldScrollHeight = Math.max(viewport.scrollHeight, 1);
    const centerX = (viewport.scrollLeft + viewport.clientWidth / 2) / oldScrollWidth;
    const centerY = (viewport.scrollTop + viewport.clientHeight / 2) / oldScrollHeight;

    scale = Math.min(4, Math.max(0.15, next));
    svg.style.width = `${Math.round(baseWidth * scale)}px`;
    svg.style.height = `${Math.round(baseHeight * scale)}px`;
    svg.style.maxWidth = 'none';
    scaleLabel.textContent = `${Math.round(scale * 100)}%`;

    if (preserveCenter) {
      requestAnimationFrame(() => {
        viewport.scrollLeft = centerX * viewport.scrollWidth - viewport.clientWidth / 2;
        viewport.scrollTop = centerY * viewport.scrollHeight - viewport.clientHeight / 2;
      });
    }
  };

  const centerViewport = () => {
    requestAnimationFrame(() => {
      viewport.scrollLeft = Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2);
      viewport.scrollTop = Math.max(0, (viewport.scrollHeight - viewport.clientHeight) / 2);
    });
  };

  const resetToFit = () => {
    const availableWidth = Math.max(viewport.clientWidth - 48, 1);
    const availableHeight = Math.max(viewport.clientHeight - 48, 1);
    const fitScale = Math.min(1, availableWidth / baseWidth, availableHeight / baseHeight);
    setScale(fitScale, false);
    centerViewport();
  };

  const pan = (direction: 'left' | 'right' | 'up' | 'down') => {
    const horizontalStep = Math.max(120, Math.min(viewport.clientWidth * 0.55, 360));
    const verticalStep = Math.max(120, Math.min(viewport.clientHeight * 0.55, 360));
    viewport.scrollBy({
      left: direction === 'left' ? -horizontalStep : direction === 'right' ? horizontalStep : 0,
      top: direction === 'up' ? -verticalStep : direction === 'down' ? verticalStep : 0,
      behavior: 'smooth',
    });
  };

  const dialog = overlay.querySelector<HTMLElement>('.mermaid-viewer-dialog')!;
  const scrim = overlay.querySelector<HTMLElement>('.mermaid-viewer-scrim')!;
  const focusOwner = containDialog(dialog);
  let closing = false;
  let disposed = false;
  let revision = 0;
  let animations: Animation[] = [];
  const animate = (out: boolean) => {
    const from = [getComputedStyle(scrim).opacity, getComputedStyle(dialog).opacity, getComputedStyle(dialog).transform];
    animations.forEach((animation) => animation.cancel());
    animations = [
      scrim.animate([{ opacity: from[0] }, { opacity: out ? 0 : 1 }], { duration: popupDuration(out), easing: popupEase, fill: 'forwards' }),
      dialog.animate([{ opacity: from[1], transform: from[2] }, { opacity: out ? 0 : 1, transform: out ? 'scale(.96)' : 'scale(1)' }], { duration: popupDuration(out), easing: popupEase, fill: 'forwards' })
    ];
    return Promise.all(animations.map((animation) => animation.finished.catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
    })));
  };
  scrim.style.opacity = '0';
  dialog.style.opacity = '0';
  dialog.style.transform = 'scale(.96)';
  void animate(false);
  const observer = new MutationObserver(() => { if (!anchor.isConnected) finishViewer(); });
  observer.observe(document.body, { childList: true, subtree: true });
  mermaidViewer = { block, reopen() {
    if (!closing || disposed) return;
    closing = false;
    revision++;
    void animate(false);
    closeButton.focus();
  } };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeViewer();
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setScale(scale * 1.2);
      return;
    }
    if (event.key === '-') {
      event.preventDefault();
      setScale(scale / 1.2);
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      resetToFit();
      return;
    }
    const directions: Record<string, 'left' | 'right' | 'up' | 'down'> = {
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
    };
    const direction = directions[event.key];
    if (direction) {
      event.preventDefault();
      pan(direction);
    }
  };

  function finishViewer() {
    if (disposed) return;
    disposed = true;
    revision++;
    observer.disconnect();
    animations.forEach((animation) => animation.cancel());
    document.removeEventListener('keydown', onKeyDown);
    if (originalStyle === null) svg.removeAttribute('style');
    else svg.setAttribute('style', originalStyle);
    anchor.replaceWith(svg);
    overlay.remove();
    document.body.classList.remove('mermaid-viewer-open');
    mermaidViewer = null;
    focusOwner.destroy();
  }

  function closeViewer() {
    if (closing || disposed) return;
    closing = true;
    const current = ++revision;
    void animate(true).then(() => { if (current === revision) finishViewer(); });
  }

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target === scrim) closeViewer();
  });
  overlay.querySelector<HTMLButtonElement>('[data-action="zoom-in"]')?.addEventListener('click', () => setScale(scale * 1.2));
  overlay.querySelector<HTMLButtonElement>('[data-action="zoom-out"]')?.addEventListener('click', () => setScale(scale / 1.2));
  overlay.querySelector<HTMLButtonElement>('[data-action="reset"]')?.addEventListener('click', resetToFit);
  closeButton.addEventListener('click', closeViewer);
  overlay.querySelectorAll<HTMLButtonElement>('[data-pan]').forEach((button) => {
    button.addEventListener('click', () => {
      const direction = button.dataset['pan'] as 'left' | 'right' | 'up' | 'down' | undefined;
      if (direction) pan(direction);
    });
  });

  document.addEventListener('keydown', onKeyDown);
  resetToFit();
  closeButton.focus();
}

let mermaidRenderQueue = Promise.resolve();

/** Serialize Mermaid's global configuration and retain source for theme changes. */
export function initMermaid(container: HTMLElement): Promise<void> {
  mermaidRenderQueue = mermaidRenderQueue.then(() => renderMermaid(container));
  return mermaidRenderQueue;
}

async function renderMermaid(container: HTMLElement): Promise<void> {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>('.rk-mermaid'))
    .filter((el) => !el.closest('.rk-tab-panel[hidden]'));
  if (!blocks.length || !container.isConnected) return;
  try {
    // @ts-expect-error mermaid global
    let mermaid = window['mermaid'] as { initialize: (cfg: object) => void; run: (opts: object) => Promise<void> | void } | undefined;
    if (!mermaid) {
      await loadScriptOnce('https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.min.js');
      // @ts-expect-error mermaid global
      mermaid = window['mermaid'] as typeof mermaid;
    }
    if (!mermaid) return;
    const root = document.documentElement;
    const isDark = root.getAttribute('data-theme') !== 'light';
    const styles = getComputedStyle(root);
    const accent = styles.getPropertyValue('--accent').trim() || '#b76e00';
    const surface = isDark ? '#222d29' : '#fff7e5';
    const text = isDark ? '#fff4da' : '#302419';
    // Mermaid requires concrete colours, not CSS variables or color-mix strings.
    const swatch = document.createElement('canvas');
    swatch.width = swatch.height = 1;
    const ctx = swatch.getContext('2d', { willReadFrequently: true });
    const mix = (weight: number) => {
      if (!ctx) return surface;
      ctx.fillStyle = `color-mix(in srgb, ${accent} ${weight}%, ${surface})`;
      ctx.fillRect(0, 0, 1, 1);
      return '#' + Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('');
    };
    const node = mix(16);
    const resolveCss = (css: string, fallback: string) => {
      if (!ctx || !css) return fallback;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = fallback;
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return '#' + Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('');
    };
    const line = resolveCss(styles.getPropertyValue('--hg-accent-text').trim(), isDark ? '#e6b76c' : '#81511d');
    mermaid.initialize({
      startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
      // SVG text avoids host prose CSS changing foreignObject measurements.
      htmlLabels: false, flowchart: { htmlLabels: false }, theme: 'base',
      themeVariables: {
        darkMode: isDark, fontFamily: styles.getPropertyValue('--font-sans').trim(), fontSize: '16px',
        background: surface, primaryColor: node, primaryTextColor: text, primaryBorderColor: line,
        secondaryColor: mix(8), secondaryTextColor: text, secondaryBorderColor: line,
        tertiaryColor: surface, tertiaryTextColor: text, tertiaryBorderColor: line,
        textColor: text, lineColor: line, mainBkg: node, nodeBkg: node, nodeBorder: line,
        edgeLabelBackground: surface, clusterBkg: mix(5), clusterBorder: line,
        actorBkg: node, actorBorder: line, actorTextColor: text,
        signalColor: line, signalTextColor: text, labelBoxBkgColor: surface,
        labelBoxBorderColor: line, labelTextColor: text, loopTextColor: text,
        noteBkgColor: mix(12), noteTextColor: text, noteBorderColor: line,
        titleColor: text, stateLabelColor: text, compositeBackground: surface,
      },
    });
    blocks.forEach((el) => {
      const source = el.dataset['mermaidSource'] ?? el.textContent ?? '';
      el.dataset['mermaidSource'] = source;
      el.replaceChildren(document.createTextNode(source));
      el.removeAttribute('data-processed');
      delete el.dataset['mermaidViewerInit'];
      el.classList.remove('mermaid-error', 'mermaid-rendered');
      el.removeAttribute('aria-label');
      if (!el.id) el.id = `mermaid-${crypto.randomUUID()}`;
    });
    await mermaid.run({ nodes: Array.from(blocks) });

    blocks.forEach((block) => {
      if (block.dataset['mermaidViewerInit'] === '1' || !block.querySelector('svg')) return;
      block.classList.add('mermaid-rendered');
      // Measure connected SVG geometry, after site fonts/styles have applied.
      // Mermaid's detached measurement can otherwise clip the final diagram.
      const svg = block.querySelector<SVGSVGElement>('svg')!;
      const bounds = svg.getBBox();
      if (bounds.width > 0 && bounds.height > 0) {
        const width = bounds.width + 32;
        svg.setAttribute('viewBox', `${bounds.x - 16} ${bounds.y - 16} ${width} ${bounds.height + 32}`);
        svg.style.width = `${width}px`;
        svg.style.maxWidth = '100%';
        svg.style.height = 'auto';
      }
      block.dataset['mermaidViewerInit'] = '1';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mermaid-expand-btn';
      button.setAttribute('aria-label', 'Open diagram viewer');
      button.setAttribute('title', 'Open diagram viewer');
      button.innerHTML = '<span aria-hidden="true">↗</span><span>Expand</span>';
      button.addEventListener('click', () => openMermaidViewer(block));
      block.appendChild(button);
    });
  } catch (error) {
    console.warn('Mermaid diagram could not render; source remains available.', error);
    blocks.forEach((block) => {
      if (block.querySelector('svg')) return;
      block.classList.add('mermaid-error');
      block.setAttribute('aria-label', 'Diagram could not render; source shown');
    });
  }
}

/** Make all <table> headers in .article-body sortable. */
export function initSortableTables(container: HTMLElement): void {
  container.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
    if (!table.parentElement?.classList.contains('table-scroll-wrap')) {
      const wrapper = document.createElement('div');
      wrapper.className = 'table-scroll-wrap';
      wrapper.setAttribute('role', 'region');
      wrapper.setAttribute('aria-label', 'Scrollable table');
      wrapper.tabIndex = 0;
      table.parentNode?.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    }

    // Chapters keep directory children grouped through their dedicated sorter.
    if (table.classList.contains('chapters-table')) return;
    if (table.dataset['sortInit']) return;
    table.dataset['sortInit'] = '1';
    const thead = table.querySelector('thead');
    if (!thead) return;
    const headers = thead.querySelectorAll<HTMLTableCellElement>('th');
    headers.forEach((th, colIndex) => {
      th.style.cursor = 'pointer';
      th.style.userSelect = 'none';
      th.tabIndex = 0;
      th.setAttribute('scope', 'col');
      th.setAttribute('aria-sort', 'none');
      th.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); th.click(); }
      });
      
      th.addEventListener('click', () => {
        const tbody = table.querySelector('tbody');
        if (!tbody) return;
        const rows = Array.from(tbody.querySelectorAll('tr'));
        const cur = th.getAttribute('aria-sort') ?? 'none';
        const asc = cur !== 'ascending';
        headers.forEach((h) => h.setAttribute('aria-sort', 'none'));
        th.setAttribute('aria-sort', asc ? 'ascending' : 'descending');
        rows.sort((a, b) => {
          const ca = a.querySelectorAll('td')[colIndex]?.textContent?.trim() ?? '';
          const cb = b.querySelectorAll('td')[colIndex]?.textContent?.trim() ?? '';
          const na = parseFloat(ca), nb = parseFloat(cb);
          const numeric = !isNaN(na) && !isNaN(nb) && ca !== '' && cb !== '';
          return numeric ? (asc ? na - nb : nb - na) : (asc ? ca.localeCompare(cb) : cb.localeCompare(ca));
        });
        rows.forEach((r) => tbody.appendChild(r));
      });
    });
  });
}

/** Hydrate ::toc() toggle buttons (collapse/expand). */
export function initTocBlocks(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('.toc-toggle-btn').forEach((btn) => {
    if (btn.dataset['bound'] === '1') return;
    btn.dataset['bound'] = '1';
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toc-target');
      if (!targetId) return;
      const content = document.getElementById(targetId);
      if (!content) return;
      const expanded = btn.getAttribute('aria-expanded') !== 'false';
      btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      btn.setAttribute('aria-label', expanded ? 'Expand table of contents' : 'Collapse table of contents');
      const block = btn.closest<HTMLElement>('.toc-block');
      if (block && content.querySelector(':scope > .toc-content-inner')) {
        // Accordion: CSS animates the grid track; inert keeps collapsed links out of tab order.
        block.dataset['open'] = expanded ? 'false' : 'true';
        content.inert = expanded;
      } else {
        content.hidden = expanded;
      }
    });
  });
}

/** Resolve file attachment sizes via HEAD requests. */
export async function initFileAttachmentSizes(container: HTMLElement): Promise<void> {
  const els = container.querySelectorAll<HTMLElement>('.file-attachment-size[data-size-url]');
  await Promise.all(
    Array.from(els).map(async (el) => {
      const url = el.dataset['sizeUrl'] ?? '';
      el.removeAttribute('data-size-url');
      try {
        const res = await fetch(url, { method: 'HEAD' });
        if (res.ok) {
          const cl = res.headers.get('content-length');
          el.textContent = cl ? formatFileSize(parseInt(cl, 10)) : '';
        }
      } catch {
        // size unavailable
      }
    })
  );
}

/**
 * Run all post-render initialisers in order.
 * Call this once after setting innerHTML with the rendered markdown.
 */
export async function initArticleFeatures(container: HTMLElement): Promise<void> {
  // Raw HTML anchors get the same treatment, without rewriting authored markup or image links.
  container.querySelectorAll<HTMLAnchorElement>('p > a:not([class]), li > a:not([class]), td > a:not([class])').forEach(link => {
    if (link.closest('.toc-block') || link.querySelector('img, svg, code') || !link.getAttribute('href') || link.getAttribute('href')!.startsWith('#')) return;
    const href = link.getAttribute('href')!;
    const text = link.textContent?.trim() || '';
    link.classList.add('prose-link');
    if (!link.children.length && (!text || text === href)) link.innerHTML = readableLinkLabel(href, text);
    link.insertAdjacentHTML('afterbegin', linkSiteIcon(href));
    if (link.target === '_blank') {
      link.relList.add('noopener', 'noreferrer');
      const hint = document.createElement('span');
      hint.className = 'link-new-tab';
      hint.textContent = ' (opens in a new tab)';
      link.appendChild(hint);
    }
  });
  container.querySelectorAll<HTMLImageElement>('.link-site-icon img:not([data-icon-init])').forEach(img => {
    img.dataset.iconInit = '1';
    const settle = () => img.parentElement?.classList.toggle('has-favicon', img.naturalWidth > 0);
    img.addEventListener('load', settle, { once: true });
    img.addEventListener('error', settle, { once: true });
    if (img.complete) settle();
  });
  initArticleImages(container);
  initProgressBars(container);
  initVideoPlayers(container);
  initCodeBlocks(container);
  initSortableTables(container);
  initTocBlocks(container);
  initTabContainers(container, (panel) => {
    // Diagrams/charts measure their layout after a hidden tab is revealed.
    void Promise.all([initCharts(panel), initMermaid(panel)]);
  });
  initComponentLists(container);
  initChaptersTables(container);
  initCarousels(container);
  await Promise.all([
    initHighlight(container),
    initCharts(container),
    initMermaid(container),
    initFileAttachmentSizes(container),
  ]);
}

function initCarousels(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('.content-carousel:not([data-carousel-init])').forEach((carousel) => {
    carousel.dataset['carouselInit'] = '1';
    const track = carousel.querySelector<HTMLElement>('.content-carousel-track');
    const stage = carousel.querySelector<HTMLElement>('.content-carousel-stage');
    const slides = Array.from(carousel.querySelectorAll<HTMLElement>('.content-carousel-slide'));
    const prevBtn = carousel.querySelector<HTMLButtonElement>('.content-carousel-prev');
    const nextBtn = carousel.querySelector<HTMLButtonElement>('.content-carousel-next');
    const status = carousel.querySelector<HTMLElement>('.carousel-status');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    if (!track || !stage || slides.length === 0) return;
    if (prevBtn) prevBtn.hidden = slides.length < 2;
    if (nextBtn) nextBtn.hidden = slides.length < 2;

    let current = 0;
    let touchStartX = 0;
    let touchStartY = 0;

    function update(animated = true) {
      const sw = slides[0]?.offsetWidth ?? 0;
      const gap = parseFloat(getComputedStyle(track!).gap || '0') || 0;
      const cw = carousel.querySelector<HTMLElement>('.content-carousel-viewport')?.clientWidth ?? stage!.clientWidth;
      const offset = -(current * (sw + gap)) + cw / 2 - sw / 2;
      track!.style.transition = animated && !reducedMotion.matches ? 'transform var(--duration-fast) var(--ease-smooth-out)' : 'none';
      track!.style.transform = `translateX(${offset}px)`;
      slides.forEach((s, i) => {
        s.classList.toggle('active', i === current);
        s.setAttribute('aria-current', i === current ? 'true' : 'false');
        s.setAttribute('aria-hidden', i === current ? 'false' : 'true');
        s.tabIndex = i === current ? 0 : -1;
      });
      if (status) status.textContent = `${current + 1} / ${slides.length}`;
    }

    function goTo(idx: number, animated = true) {
      current = ((idx % slides.length) + slides.length) % slides.length;
      update(animated);
    }

    // Navigation stays user-controlled; never move a reading/focused slide.
    prevBtn?.addEventListener('click', () => goTo(current - 1));
    nextBtn?.addEventListener('click', () => goTo(current + 1));

    stage.addEventListener('touchstart', (e) => { touchStartX = e.touches[0].clientX; touchStartY = e.touches[0].clientY; }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 40) goTo(dx < 0 ? current + 1 : current - 1);
    }, { passive: true });

    carousel.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const moveFocus = slides.includes(e.target as HTMLElement);
      goTo(current + (e.key === 'ArrowLeft' ? -1 : 1));
      if (moveFocus) slides[current].focus({ preventScroll: true });
    });

    const observer = new ResizeObserver(() => {
      if (!carousel.isConnected) { observer.disconnect(); return; }
      update(false);
    });
    observer.observe(stage);
    update(false);
  });
}

function initProgressBars(container: HTMLElement): void {
  const fills = container.querySelectorAll<HTMLElement>('.rk-progress-fill:not([data-animated])');
  if (!fills.length) return;
  const animate = (fill: HTMLElement) => {
    fill.dataset['animated'] = '1';
    requestAnimationFrame(() => fill.classList.add('rk-progress-animating'));
  };
  if (!('IntersectionObserver' in window)) {
    fills.forEach(animate);
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const fill = entry.target as HTMLElement;
      observer.unobserve(fill);
      animate(fill);
    });
  }, { threshold: 0.3 });
  fills.forEach((fill) => {
    observer.observe(fill);
    window.setTimeout(() => {
      if (!fill.dataset['animated']) {
        observer.unobserve(fill);
        animate(fill);
      }
    }, 450);
  });
}

function initArticleImages(container: HTMLElement): void {
  container.querySelectorAll<HTMLImageElement>('img:not(.link-site-icon img)').forEach((img) => {
    const shell = img.closest<HTMLElement>('.is-loading, .post-card-thumb, .gallery-card-img, .gallery-stack-card, .article-cover, .poem-cover, .img-skeleton, .content-card-img, .content-carousel-img');
    const lqip = img.dataset['lqip'];
    if (shell && lqip && !shell.classList.contains('lqip-shown')) {
      shell.style.setProperty('--lqip-url', `url("${lqip}")`);
      shell.classList.add('lqip-shown');
    }
    const settle = () => {
      if (shell && !lqip && (img.currentSrc || img.src)) {
        shell.style.setProperty('--lqip-url', `url("${img.currentSrc || img.src}")`);
        shell.classList.add('lqip-shown');
      }
      img.classList.add('loaded');
      shell?.classList.remove('is-loading');
      shell?.classList.add('is-loaded');
    };
    if (img.complete) settle();
    else {
      img.addEventListener('load', settle, { once: true });
      img.addEventListener('error', settle, { once: true });
    }
  });
}

let codeToastTimer: number | undefined;

function showCodeToast(message: string): void {
  let toast = document.querySelector<HTMLElement>('.code-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'code-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  if (codeToastTimer) window.clearTimeout(codeToastTimer);
  codeToastTimer = window.setTimeout(() => toast?.classList.remove('show'), 1800);
}

function initCodeBlocks(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('pre').forEach((pre) => {
    if (pre.parentElement?.classList.contains('code-block-wrap')) return;
    const code = pre.querySelector('code');
    if (!code) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-block-wrap';
    pre.parentNode?.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    const codeText = code.textContent ?? '';
    const lines = codeText.split(/\r?\n/).length;
    if (lines > 18 || codeText.length > 1100) {
      wrap.classList.add('is-collapsed');
      const fade = document.createElement('div');
      fade.className = 'code-fade';
      wrap.appendChild(fade);
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'code-toggle-btn';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.textContent = 'Expand';
      toggle.title = 'Expand code';
      toggle.addEventListener('click', () => {
        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        wrap.classList.toggle('is-collapsed', expanded);
        toggle.textContent = expanded ? 'Expand' : 'Collapse';
        toggle.title = expanded ? 'Expand code' : 'Collapse code';
      });
      wrap.appendChild(toggle);
    }
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'code-copy-btn';
    copy.title = 'Copy code';
    copy.setAttribute('aria-label', 'Copy code');
    const copyIcon = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="5" y="5" width="9" height="9" rx="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M11 5V3.5A1.5 1.5 0 009.5 2h-6A1.5 1.5 0 002 3.5v6A1.5 1.5 0 003.5 11H5" stroke="currentColor" stroke-width="1.3"/></svg>';
    const copiedIcon = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3 8.5l3 3 7-7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    // Icon swap (copy \u2194 check) with the check drawing itself in on success.
    copy.innerHTML = `<span class="t-icon-swap" data-state="a"><span class="t-icon" data-icon="a">${copyIcon}</span><span class="t-icon" data-icon="b"><span class="t-success-check" data-state="out">${copiedIcon}</span></span></span>`;
    const swap = copy.querySelector<HTMLElement>('.t-icon-swap')!;
    const check = copy.querySelector<HTMLElement>('.t-success-check')!;
    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(codeText);
      } catch (error) {
        console.warn('[code] copy failed:', error);
        clearTimeout(resetTimer);
        copy.classList.remove('copied');
        swap.dataset['state'] = 'a';
        showCodeToast('Could not copy code');
        return;
      }
      copy.classList.add('copied');
      swap.dataset['state'] = 'b';
      check.dataset['state'] = 'out';
      void check.offsetWidth; // reflow so the draw replays on repeat clicks
      check.dataset['state'] = 'in';
      showCodeToast('Code copied');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        copy.classList.remove('copied');
        swap.dataset['state'] = 'a';
      }, 2000);
    });
    wrap.appendChild(copy);
  });
}

function initVideoPlayers(container: HTMLElement): void {
  container.querySelectorAll<HTMLAnchorElement>('.article-body a.video-player').forEach((anchor) => {
    if (anchor.dataset['videoInit'] === '1') return;
    anchor.dataset['videoInit'] = '1';
    const href = anchor.getAttribute('href') ?? '';
    const img = anchor.querySelector<HTMLImageElement>('img');
    const title = img?.alt || anchor.dataset['title'] || '';
    const thumbSrc = img?.getAttribute('src') || anchor.dataset['thumbnail'] || '';
    if (!href || !thumbSrc) return;
    const player = document.createElement('button');
    player.type = 'button';
    player.className = 'video-player';
    player.setAttribute('aria-label', `${title ? `Open video: ${title}` : 'Open video'} (opens in a new tab)`);
    player.innerHTML = `
      <img src="${escapeHtml(thumbSrc)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async">
      <div class="video-player-overlay">
        <div class="video-player-play">
          <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
        </div>
        ${title ? `<div class="video-player-title">${escapeHtml(title)}</div>` : ''}
      </div>`;
    player.addEventListener('click', () => window.open(href, '_blank', 'noopener,noreferrer'));
    anchor.replaceWith(player);
  });
}

function initChaptersTables(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('.chapters-block').forEach((block) => {
    if (block.dataset['init']) return;
    block.dataset['init'] = '1';
    const tbody = block.querySelector('tbody');
    if (!tbody) return;

    const getTopRows = () => Array.from(tbody.querySelectorAll<HTMLTableRowElement>('.chapters-row:not(.chapters-row-child)'));
    const hideChildren = () => tbody.querySelectorAll<HTMLTableRowElement>('.chapters-row-child').forEach((row) => { row.hidden = true; });

    block.querySelectorAll<HTMLTableCellElement>('.chapters-th-sortable').forEach((th) => {
      th.tabIndex = 0;
      th.setAttribute('aria-sort', 'none');
      th.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); th.click(); }
      });
      th.addEventListener('click', () => {
        const col = th.dataset['col'];
        const next = th.dataset['order'] === 'asc' ? 'desc' : 'asc';
        block.querySelectorAll<HTMLElement>('.chapters-th-sortable').forEach((header) => { header.dataset['order'] = ''; header.setAttribute('aria-sort', 'none'); });
        th.dataset['order'] = next;
        th.setAttribute('aria-sort', next === 'asc' ? 'ascending' : 'descending');
        const rows = getTopRows();
        rows.forEach((row) => { row.hidden = false; row.dataset['expanded'] = 'false'; if (row.classList.contains('chapters-row-dir')) row.setAttribute('aria-expanded', 'false'); });
        hideChildren();
        rows.sort((a, b) => {
          if (col === 'date') {
            const ta = new Date(a.dataset['date'] ?? '').getTime() || 0;
            const tb = new Date(b.dataset['date'] ?? '').getTime() || 0;
            return next === 'asc' ? ta - tb : tb - ta;
          }
          const va = (a.dataset['title'] ?? '').toLowerCase();
          const vb = (b.dataset['title'] ?? '').toLowerCase();
          return next === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
        });
        for (const row of rows) {
          tbody.appendChild(row);
          if (row.classList.contains('chapters-row-dir')) {
            const id = row.dataset['dirId'];
            tbody.querySelectorAll<HTMLTableRowElement>(`.chapters-row-child[data-parent-dir="${CSS.escape(id ?? '')}"]`).forEach((child) => tbody.appendChild(child));
          }
        }
      });
    });

    block.querySelectorAll<HTMLElement>('.chapters-row-dir, .chapters-row-page, .chapters-row-child[data-slug]').forEach((row) => {
      row.tabIndex = 0;
      if (row.classList.contains('chapters-row-dir')) row.setAttribute('aria-expanded', 'false');
      if (row.dataset.slug && window.location.pathname.replace(/\/$/, '') === `/blog/post/${row.dataset.slug}`) {
        row.setAttribute('aria-current', 'page');
      }
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); row.click(); }
      });
    });
    block.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const dirRow = target.closest<HTMLTableRowElement>('.chapters-row-dir');
      if (dirRow) {
        const id = dirRow.dataset['dirId'];
        const expanded = dirRow.dataset['expanded'] === 'true';
        dirRow.dataset['expanded'] = expanded ? 'false' : 'true';
        dirRow.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        block.querySelectorAll<HTMLTableRowElement>(`.chapters-row-child[data-parent-dir="${CSS.escape(id ?? '')}"]`).forEach((row) => {
          row.hidden = expanded;
        });
        return;
      }
      const postRow = target.closest<HTMLTableRowElement>('.chapters-row-page, .chapters-row-child[data-slug]');
      const slug = postRow?.dataset['slug'];
      if (slug) window.location.href = `/blog/post/${slug}`;
    });
  });
}

function initComponentLists(container: HTMLElement): void {
  container.querySelectorAll<HTMLInputElement>('.component-list-search').forEach((input) => {
    if (input.dataset['init']) return;
    input.dataset['init'] = '1';
    const listId = input.dataset['list'];
    const list = listId ? container.querySelector<HTMLElement>(`#${CSS.escape(listId)}`) : null;
    if (!list) return;
    input.addEventListener('input', () => {
      const query = input.value.trim().toLowerCase();
      const cards = Array.from(list.querySelectorAll<HTMLElement>('.component-card'));
      let visible = 0;
      for (const card of cards) {
        const haystack = `${card.dataset['title'] ?? ''} ${card.dataset['desc'] ?? ''}`;
        const show = !query || haystack.includes(query);
        card.hidden = !show;
        if (show) visible += 1;
      }
      let empty = list.querySelector<HTMLElement>('.component-list-empty');
      if (!visible) {
        if (!empty) {
          empty = document.createElement('p');
          empty.className = 'component-list-empty';
          empty.textContent = 'No components match your search.';
          list.appendChild(empty);
        }
      } else {
        empty?.remove();
      }
    });
  });
}

// ── Script loader helper ──────────────────────────────

const _loadedScripts = new Set<string>();
const _pendingScripts = new Map<string, Promise<void>>();

function loadScriptOnce(src: string): Promise<void> {
  if (_loadedScripts.has(src)) return Promise.resolve();
  if (_pendingScripts.has(src)) return _pendingScripts.get(src)!;
  const p = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.defer = true;
    script.onload = () => { _loadedScripts.add(src); resolve(); };
    script.onerror = () => reject(new Error(`Failed to load: ${src}`));
    document.head.appendChild(script);
  });
  _pendingScripts.set(src, p);
  return p;
}

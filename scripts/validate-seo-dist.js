/**
 * SEO Dist Validator - runs AFTER SvelteKit build.
 * Validates generated static HTML for every URL advertised in sitemap.xml.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BUILD_DIR = path.join(ROOT, 'sveltekit', 'build');
const STATIC_DIR = path.join(ROOT, 'sveltekit', 'static');
const SITEMAP_PATH = path.join(STATIC_DIR, 'sitemap.xml');
const ROBOTS_PATH = path.join(STATIC_DIR, 'robots.txt');

let errors = 0;
let warnings = 0;

function error(msg) {
  console.error(`  x ERROR: ${msg}`);
  errors++;
}

function warn(msg) {
  console.warn(`  ! WARN: ${msg}`);
  warnings++;
}

function ok(msg) {
  console.log(`  OK ${msg}`);
}

function readFile(filePath) {
  return fs.readFileSync(filePath, 'utf-8');
}

function extractSitemapUrls(xml) {
  return Array.from(xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g))
    .map((match) => match[1].trim())
    .filter(Boolean);
}

function htmlPathForUrl(url) {
  const parsed = new URL(url);
  const pathname = decodeURIComponent(parsed.pathname);
  if (pathname === '/') return path.join(BUILD_DIR, 'index.html');
  return path.join(BUILD_DIR, pathname.replace(/^\/+/, ''), 'index.html');
}

function buildDestinationCandidates(pathname) {
  const clean = decodeURIComponent(pathname).replace(/^\/+/, '').replace(/\/+$/, '');
  if (!clean) return [path.join(BUILD_DIR, 'index.html')];
  if (/\.[a-z0-9]+$/i.test(clean)) {
    return [path.join(BUILD_DIR, clean)];
  }
  return [
    path.join(BUILD_DIR, clean, 'index.html'),
    path.join(BUILD_DIR, `${clean}.html`),
  ];
}

function extractInternalLinks(html, pageUrl, siteOrigin = new URL(pageUrl).origin) {
  const links = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>/gi)) {
    const href = match[1].trim();
    if (!href || /^(mailto:|tel:|javascript:)/i.test(href)) continue;
    try {
      const parsed = new URL(href, pageUrl);
      if (parsed.origin !== siteOrigin) continue;
      links.add(parsed.pathname);
    } catch {
      // Invalid hrefs are handled by the browser; only valid internal routes are checked here.
    }
  }
  return [...links];
}

function countMatches(text, regex) {
  return (text.match(regex) || []).length;
}

function firstMatch(text, regex) {
  const match = text.match(regex);
  return match ? match[1] : '';
}

function hasNoindex(html) {
  const robots = firstMatch(
    html,
    /<meta\s+[^>]*name=["']robots["'][^>]*content=["']([^"']+)["'][^>]*>/i
  );
  return /\bnoindex\b/i.test(robots);
}

function parseDefaultRobotsDisallows(robots) {
  const disallows = [];
  let appliesToDefaultAgent = false;

  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line) continue;

    const userAgent = line.match(/^User-agent:\s*(.+)$/i);
    if (userAgent) {
      appliesToDefaultAgent = userAgent[1].trim() === '*';
      continue;
    }

    if (appliesToDefaultAgent && /^Disallow:/i.test(line)) {
      const value = line.replace(/^Disallow:\s*/i, '').trim();
      if (value) disallows.push(value);
    }
  }

  return disallows;
}

function isBlockedByRobots(pathname, disallows) {
  return disallows.some((rule) => {
    if (rule === '/') return true;
    return pathname.startsWith(rule);
  });
}

async function validateSeoDist() {
  const { resolveAdsenseConfig } = await import('../sveltekit/src/lib/advertising.js');
  console.log('\nValidating built static HTML for SEO...\n');

if (!fs.existsSync(BUILD_DIR)) {
  error(`Build directory not found: ${BUILD_DIR}`);
  process.exit(1);
}

if (!fs.existsSync(SITEMAP_PATH)) {
  error(`sitemap.xml not found: ${SITEMAP_PATH}`);
  process.exit(1);
}

const sitemapUrls = extractSitemapUrls(readFile(SITEMAP_PATH));
if (sitemapUrls.length === 0) {
  error('sitemap.xml has no <loc> entries');
  process.exit(1);
}

const robotsText = fs.existsSync(ROBOTS_PATH) ? readFile(ROBOTS_PATH) : '';
const disallows = parseDefaultRobotsDisallows(robotsText);
if (!robotsText) warn('robots.txt not found; skipping robots block checks');

// Account verification must exist in prerendered HTML, not only after a click.
// ads.txt intentionally uses pub-..., while HTML uses ca-pub-....
const siteConfigPath = path.join(STATIC_DIR, 'metadata', 'config.json');
const siteConfig = fs.existsSync(siteConfigPath) ? JSON.parse(readFile(siteConfigPath)) : null;
const adsense = resolveAdsenseConfig(siteConfig);
const expectedAdAccount = adsense.clientId;
if (adsense.enabled) {
  const adsTxtPath = path.join(BUILD_DIR, 'ads.txt');
  if (!fs.existsSync(adsTxtPath)) {
    error('Built site is missing root ads.txt despite enabled AdSense configuration');
  } else {
    const lines = readFile(adsTxtPath).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!lines.includes(adsense.adsTxtLine)) {
      error('Built ads.txt does not match the configured AdSense seller record');
    }
  }
} else if (fs.existsSync(path.join(BUILD_DIR, 'ads.txt'))) {
  error('AdSense disabled but built site still publishes ads.txt');
}

let checked = 0;
let missingHtml = 0;
let missingTitle = 0;
let duplicateTitle = 0;
let repeatedTitle = 0;
let repeatedDescription = 0;
let missingDescription = 0;
let missingCanonical = 0;
let noindexCount = 0;
let jsonLdErrors = 0;
let robotsBlocked = 0;
let duplicateCanonical = 0;
let duplicateDescription = 0;
let duplicateRobots = 0;
let loadingFallbacks = 0;
let missingArticleBody = 0;
const seenTitles = new Map();
const descriptionToUrls = new Map();

for (const url of sitemapUrls) {
  const parsed = new URL(url);
  const filePath = htmlPathForUrl(url);
  const relativeFile = path.relative(BUILD_DIR, filePath);

  if (!fs.existsSync(filePath)) {
    error(`${parsed.pathname}: sitemap URL missing built HTML (${relativeFile})`);
    missingHtml++;
    continue;
  }

  const html = readFile(filePath);
  checked++;

  const head = firstMatch(html, /<head\b[^>]*>([\s\S]*?)<\/head>/i);
  const adsenseTags = [...head.matchAll(/<meta\b[^>]*name=["']google-adsense-account["'][^>]*>/gi)];
  if (expectedAdAccount) {
    if (adsenseTags.length !== 1 || firstMatch(adsenseTags[0]?.[0] ?? '', /content=["']([^"']+)["']/i) !== expectedAdAccount) {
      error(`${relativeFile}: expected exactly one server-rendered google-adsense-account meta tag with ${expectedAdAccount}`);
    }
  } else if (adsenseTags.length > 0) {
    error(`${relativeFile}: AdSense is disabled but publisher metadata was emitted`);
  }

  const titles = [...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)];
  if (titles.length === 0 || !titles[0][1].trim()) {
    error(`${relativeFile}: missing or empty <title>`);
    missingTitle++;
  }
  if (titles.length > 1) {
    error(`${relativeFile}: has ${titles.length} titles (layout and route titles must not compete)`);
    duplicateTitle++;
  }
  if (titles.length === 1 && titles[0][1].trim()) {
    const title = titles[0][1].replace(/\s+/g, ' ').trim();
    const previousUrl = seenTitles.get(title);
    if (previousUrl) {
      error(`${relativeFile}: shares title "${title}" with ${previousUrl}`);
      repeatedTitle++;
    } else {
      seenTitles.set(title, parsed.pathname);
    }
  }

  const description = firstMatch(
    head,
    /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i
  ).replace(/\s+/g, ' ').trim();
  if (!description) {
    error(`${relativeFile}: missing or empty meta description`);
    missingDescription++;
  } else {
    const urls = descriptionToUrls.get(description) ?? [];
    urls.push(parsed.pathname);
    descriptionToUrls.set(description, urls);
  }

  if (!/<link\s+[^>]*rel=["']canonical["'][^>]*href=["'][^"']+["'][^>]*>/i.test(html)) {
    error(`${relativeFile}: missing canonical link`);
    missingCanonical++;
  }

  // The canonical must match the exact URL published in the sitemap,
  // including its trailing slash. Existence alone is not enough.
  const canonicalHref = firstMatch(
    head,
    /<link\s+[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i
  );
  if (canonicalHref && canonicalHref !== url) {
    error(`${relativeFile}: canonical ${canonicalHref} differs from sitemap URL ${url}`);
  }

  if (hasNoindex(html)) {
    error(`${relativeFile}: sitemap URL renders robots noindex`);
    noindexCount++;
  }

  const canonicalCount = countMatches(head, /<link\s+[^>]*rel=["']canonical["'][^>]*>/gi);
  if (canonicalCount > 1) {
    error(`${relativeFile}: has ${canonicalCount} canonical links`);
    duplicateCanonical++;
  }

  const descriptionCount = countMatches(head, /<meta\s+[^>]*name=["']description["'][^>]*>/gi);
  if (descriptionCount > 1) {
    error(`${relativeFile}: has ${descriptionCount} meta descriptions`);
    duplicateDescription++;
  }

  const robotsCount = countMatches(head, /<meta\s+[^>]*name=["']robots["'][^>]*>/gi);
  if (robotsCount !== 1) {
    error(`${relativeFile}: expected exactly one robots meta tag, found ${robotsCount}`);
    duplicateRobots++;
  }

  for (const match of html.matchAll(/<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const ldContent = match[1].trim();
    if (!ldContent) {
      error(`${relativeFile}: empty JSON-LD script`);
      jsonLdErrors++;
      continue;
    }
    if (ldContent.startsWith('"')) {
      error(`${relativeFile}: JSON-LD is double-serialized`);
      jsonLdErrors++;
      continue;
    }
    try {
      const parsedLd = JSON.parse(ldContent);
      if (!parsedLd['@context'] || !parsedLd['@type']) {
        error(`${relativeFile}: JSON-LD missing @context or @type`);
        jsonLdErrors++;
      }
    } catch {
      error(`${relativeFile}: JSON-LD is not valid JSON`);
      jsonLdErrors++;
    }
  }

  if (robotsText && isBlockedByRobots(parsed.pathname, disallows)) {
    error(`${parsed.pathname}: sitemap URL is blocked by robots.txt`);
    robotsBlocked++;
  }

  if (/<p\b[^>]*>\s*Loading…\s*<\/p>/i.test(html)) {
    error(`${relativeFile}: static HTML contains the Loading fallback instead of prerendered content`);
    loadingFallbacks++;
  }

  if (
    (parsed.pathname.startsWith('/blog/post/') || /^\/portfolio\/[^/]+\/$/.test(parsed.pathname))
    && !/<div\b[^>]*class=["'][^"']*\barticle-body\b/i.test(html)
  ) {
    error(`${relativeFile}: article detail page is missing prerendered article body`);
    missingArticleBody++;
  }
}

// Repeated site-wide fallback copy is a common regression even when every page
// has exactly one description. Warn for one duplicate pair, fail if it spreads.
for (const [description, urls] of descriptionToUrls) {
  if (urls.length >= 3) {
    error(`Same meta description appears on ${urls.length} pages: ${urls.join(', ')} (${description.slice(0, 100)})`);
    repeatedDescription++;
  } else if (urls.length === 2) {
    warn(`Shared meta description: ${urls.join(', ')}`);
  }
}

if (checked > 0) {
  ok(`Checked ${checked} built sitemap URL(s)`);
}
if (missingHtml === 0) ok('Every sitemap URL has built HTML');
if (missingTitle === 0 && duplicateTitle === 0 && repeatedTitle === 0) ok('Each checked page has exactly one unique title');
if (repeatedDescription === 0) ok('No site-wide repeated meta descriptions');
if (missingDescription === 0) ok('Meta descriptions are present on all checked pages');
if (missingCanonical === 0) ok('Canonical links are present on all checked pages');
if (duplicateCanonical === 0) ok('Canonical links are unique on all checked pages');
if (duplicateDescription === 0) ok('Meta descriptions are unique on all checked pages');
if (duplicateRobots === 0) ok('Robots meta tags are unique on all checked pages');
if (noindexCount === 0) ok('No sitemap URL renders robots noindex');
if (jsonLdErrors === 0) ok('JSON-LD scripts are valid where present');
if (robotsBlocked === 0 && robotsText) ok('robots.txt does not block sitemap URLs');
if (loadingFallbacks === 0) ok('No sitemap URL renders the Loading fallback as static content');
if (missingArticleBody === 0) ok('Article detail pages include prerendered article bodies');

// Documentation routes are currently noindexed, but still must serve their
// actual Markdown body in the initial HTML. This prevents a regression to
// client-only "Loading…" placeholders before docs are eligible for indexing.
const prerenderManifestPath = path.join(STATIC_DIR, 'metadata', 'prerender-routes.json');
if (fs.existsSync(prerenderManifestPath)) {
  const prerenderRoutes = JSON.parse(readFile(prerenderManifestPath));
  const docRoutes = prerenderRoutes.filter((route) => /^\/doc\/[^/]/.test(route));
  for (const route of docRoutes) {
    const htmlFile = htmlPathForUrl(new URL(route, sitemapUrls[0]).href);
    if (!fs.existsSync(htmlFile)) {
      error(`${route}: documentation prerender output is missing`);
      continue;
    }
    const docHtml = readFile(htmlFile);
    if (!/<div\b[^>]*class=["'][^"']*\barticle-body\b/i.test(docHtml)) {
      error(`${route}: documentation content was not rendered into static HTML`);
    }
    if (/<p\b[^>]*>\s*Loading…\s*<\/p>/i.test(docHtml)) {
      error(`${route}: documentation has a client-only Loading fallback`);
    }
  }
  if (docRoutes.length > 0) ok(`Checked ${docRoutes.length} prerendered documentation page(s)`);
}

// Shared taxonomy shells must convey noindex before JavaScript executes.
for (const kind of ['tag', 'category']) {
  const shellPath = path.join(BUILD_DIR, kind, 'index.html');
  if (!fs.existsSync(shellPath)) {
    error(`/${kind}/: shared taxonomy shell is missing built HTML`);
    continue;
  }
  const shellHtml = readFile(shellPath);
  const shellHead = firstMatch(shellHtml, /<head\b[^>]*>([\s\S]*?)<\/head>/i);
  const fallback = firstMatch(shellHtml, /<nav\b[^>]*class=["'][^"']*taxonomy-start-here[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i);
  if (!fallback) {
    error(`/${kind}/: missing static fallback navigation`);
  } else {
    const expectedLinks = Array.isArray(siteConfig?.nav) ? siteConfig.nav.filter(link =>
      typeof link.href === 'string' && link.href.startsWith('/') && !link.href.startsWith('/tag/') && !link.href.startsWith('/category/')
    ) : [];
    for (const link of expectedLinks) {
      if (!fallback.includes(`href="${link.href}"`)) error(`/${kind}/: configured fallback link ${link.href} is missing`);
    }
  }
  const robotsTags = [...shellHead.matchAll(/<meta\s+[^>]*name=["']robots["'][^>]*content=["']([^"']+)["'][^>]*>/gi)];
  if (robotsTags.length !== 1 || !/^noindex\s*,\s*follow$/i.test(robotsTags[0][1].trim())) {
    error(`/${kind}/: initial HTML must contain exactly one noindex, follow robots tag`);
  }
  if (/<link\s+[^>]*rel=["']canonical["']/i.test(shellHead)) error(`/${kind}/: noindexed query shell must not declare a pathname-only canonical`);
  if (isBlockedByRobots(`/${kind}/`, disallows)) error(`/${kind}/: robots.txt prevents discovery of noindex`);
}

// Detect stale archive files as well as incorrectly advertised sitemap routes.
const configPath = path.join(STATIC_DIR, 'metadata', 'config.json');
if (!fs.existsSync(configPath)) {
  error('Generated config.json is missing; cannot validate highlighted taxonomy output');
} else {
  const config = JSON.parse(readFile(configPath));
  const highlighted = config?.taxonomy?.highlighted_tags ?? [];
  const highlightedCategories = config?.taxonomy?.highlighted_categories ?? [];
  if (!Array.isArray(highlighted) || highlighted.some((term) => typeof term !== 'string') || !Array.isArray(highlightedCategories) || highlightedCategories.some((term) => typeof term !== 'string')) {
    error('Invalid highlighted taxonomy configuration');
  } else {
    const expected = new Set([...highlighted.map((term) => `/tag/${encodeURIComponent(term)}/`), ...highlightedCategories.map((term) => `/category/${encodeURIComponent(term)}/`)]);
    const advertised = new Set(sitemapUrls.map((url) => new URL(url).pathname));
    for (const route of advertised) {
      if ((route.startsWith('/tag/') || route.startsWith('/category/')) && !expected.has(route)) {
        error(`Non-indexable taxonomy URL ${route} is advertised in sitemap`);
      }
    }
    for (const route of expected) {
      if (!advertised.has(route)) error(`Highlighted taxonomy URL ${route} is missing from sitemap`);
      const file = htmlPathForUrl(new URL(route, sitemapUrls[0]).href);
      if (fs.existsSync(file)) {
        const archiveHtml = readFile(file);
        if (!/"@type"\s*:\s*"CollectionPage"/.test(archiveHtml)) {
          error(`${route}: curated archive is missing CollectionPage structured data`);
        }
        if (!/data-taxonomy-item/.test(archiveHtml) || !/href="\/(blog\/post|portfolio)\//.test(archiveHtml)) {
          error(`${route}: indexable archive must prerender links to article or project content`);
        }
      }
    }
    function archiveHtmlFiles(dir) {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        return entry.isDirectory() ? archiveHtmlFiles(file) : entry.name.endsWith('.html') ? [file] : [];
      });
    }
    const expectedFiles = new Set([
      path.join(BUILD_DIR, 'tag', 'index.html'),
      path.join(BUILD_DIR, 'category', 'index.html'),
      ...[...expected].map((route) => htmlPathForUrl(new URL(route, sitemapUrls[0]).href)),
    ]);
    for (const kind of ['tag', 'category']) {
      for (const file of archiveHtmlFiles(path.join(BUILD_DIR, kind))) {
        if (!expectedFiles.has(file)) error(`Stale or non-highlighted archive HTML: ${path.relative(BUILD_DIR, file)}`);
      }
    }
    ok(`Checked physical taxonomy shells and ${expected.size} highlighted archive(s)`);
  }
}

const galleryIndexPath = path.join(BUILD_DIR, 'gallery', 'index.html');
if (fs.existsSync(galleryIndexPath)) {
  const galleryHtml = readFile(galleryIndexPath);
  if (!hasNoindex(galleryHtml)) {
    error('/gallery/: expected noindex robots meta tag');
  }
  if (isBlockedByRobots('/gallery/', disallows)) {
    error('/gallery/: robots.txt prevents discovery of noindex');
  } else {
    ok('/gallery/ is crawlable so search engines can observe noindex');
  }
}

const homepagePath = path.join(BUILD_DIR, 'index.html');
let brokenHomepageLinks = 0;
if (fs.existsSync(homepagePath)) {
  const siteOrigin = new URL(sitemapUrls[0]).origin;
  const homepageUrl = `${siteOrigin}/`;
  const homepageLinks = extractInternalLinks(readFile(homepagePath), homepageUrl, siteOrigin);
  for (const pathname of homepageLinks) {
    const candidates = buildDestinationCandidates(pathname);
    if (!candidates.some((candidate) => fs.existsSync(candidate))) {
      error(`homepage internal link ${pathname} has no generated destination`);
      brokenHomepageLinks++;
    }
  }
  if (brokenHomepageLinks === 0) {
    ok(`Homepage internal links resolve to generated destinations (${homepageLinks.length} checked)`);
  }

  // Warn on broken internal page links across all sitemap HTML files so content
  // typos (e.g. stale post slugs) are surfaced during builds without blocking
  // engine PRs against older content checkouts.
  let brokenSitemapLinks = 0;
  for (const url of sitemapUrls) {
    const filePath = htmlPathForUrl(url);
    if (!fs.existsSync(filePath)) continue;
    const pagePathname = new URL(url).pathname;
    if (pagePathname === '/') continue;
    const links = extractInternalLinks(readFile(filePath), url, siteOrigin);
    for (const target of links) {
      if (target.startsWith('/cdn-cgi/')) continue;
      const candidates = buildDestinationCandidates(target);
      if (!candidates.some((candidate) => fs.existsSync(candidate))) {
        warn(`${pagePathname}: internal link ${target} has no generated destination`);
        brokenSitemapLinks++;
      }
    }
  }
  if (brokenSitemapLinks === 0) {
    ok('All internal links on sitemap pages resolve to generated destinations');
  }
} else {
  error('Homepage build output is missing; cannot validate internal links');
  brokenHomepageLinks++;
}

console.log(`\n${errors === 0 ? 'PASS' : 'FAIL'} SEO dist validation: ${errors} error(s), ${warnings} warning(s)`);
console.log(`   Sitemap URLs: ${sitemapUrls.length}; checked HTML files: ${checked}\n`);

if (errors > 0) {
  process.exit(1);
}

}
validateSeoDist().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

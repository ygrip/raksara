import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  resolveAdsenseConfig, toAdsenseClientId, matchesAdPath, isAdsensePathEligible,
} from '../sveltekit/src/lib/advertising.js';
import { isConfiguredNoindexPath } from '../sveltekit/src/lib/indexing.js';

const publisher = 'pub-1234567890123456';
const client = `ca-${publisher}`;
const record = `google.com, ${publisher}, DIRECT, f08c47fec0942fa0`;
const modern = {
  advertising: {
    adsense: {
      enabled: true,
      publisher_id: publisher,
      ads_txt: record,
      load_strategy: 'interaction',
      allowed_paths: ['/blog/post/**', '/portfolio/*'],
      excluded_paths: ['/blog/post/preview/**'],
    },
  },
};

for (const raw of [publisher, client, client.toUpperCase()]) {
  assert.equal(toAdsenseClientId(raw), client);
}
for (const raw of ['', 'pub-0000000000', 'ca-pub-00000000', 'pub-123', 'pub-123abc', 'other']) {
  assert.equal(toAdsenseClientId(raw), '', `Invalid ID: ${raw}`);
}

for (const config of [null, undefined, {}, { advertising: {} }, { advertising: { adsense: { enabled: false, publisher_id: publisher } } }]) {
  const settings = resolveAdsenseConfig(config);
  assert.equal(settings.enabled, false, 'AdSense is optional and disabled without explicit config');
  assert.equal(settings.clientId, '');
  assert.equal(settings.adsTxtLine, '');
}
assert.equal(resolveAdsenseConfig({ ...modern, advertising: { adsense: { publisher_id: publisher } } }).enabled, false, 'Modern setup needs enabled: true');
assert.equal(resolveAdsenseConfig({ adsense: record, advertising: { adsense: { enabled: false } } }).enabled, false, 'Explicit disable overrides legacy');
const settings = resolveAdsenseConfig(modern);
assert.equal(settings.enabled, true);
assert.equal(settings.clientId, client);
assert.equal(settings.publisherId, publisher);
assert.equal(settings.adsTxtLine, record);
assert.deepEqual(settings.allowedPaths, modern.advertising.adsense.allowed_paths);
assert.deepEqual(settings.excludedPaths, modern.advertising.adsense.excluded_paths);
assert.equal(settings.loadStrategy, 'interaction');
assert.equal(settings.allowLocalhost, false);
assert.equal(resolveAdsenseConfig({ advertising: { adsense: { enabled: true, publisher_id: client, load_strategy: 'immediate', allow_localhost: true } } }).loadStrategy, 'immediate');
assert.equal(resolveAdsenseConfig({ advertising: { adsense: { enabled: true, publisher_id: client, allow_localhost: true } } }).allowLocalhost, true);

const legacy = resolveAdsenseConfig({ adsense: record });
assert.equal(legacy.enabled, true, 'Keep legacy account verification');
assert.equal(legacy.clientId, client);
assert.equal(legacy.adsTxtLine, record);
assert.deepEqual(legacy.allowedPaths, [], 'Legacy config never automatically places ads');
assert.equal(isAdsensePathEligible('/blog/post/example', legacy), false);
assert.equal(resolveAdsenseConfig({ adsense: { publisher_id: publisher, enabled: false } }).enabled, false);
assert.equal(resolveAdsenseConfig({ advertising: { adsense: { enabled: true, publisher_id: publisher } } }).adsTxtLine, `google.com, ${publisher}, DIRECT`);

for (const [path, pattern, expected] of [
  ['/', '/', true], ['/blog/post/example/', '/blog/post/*', true],
  ['/blog/post/series/example/', '/blog/post/*', false],
  ['/blog/post/series/example/', '/blog/post/**', true],
  ['/blog/post/', '/blog/post/**', true],
  ['/portfolio/example/', '/portfolio/*', true],
  ['/portfolio/example/test/', '/portfolio/*', false],
  ['/tag/java/', '/blog/post/**', false],
  ['/x', 'x', false], ['/foo/bar', '/foo/ba*', false],
]) {
  assert.equal(matchesAdPath(path, pattern), expected, `Pattern ${pattern} on ${path}`);
}
for (const path of ['/blog/post/hello/', '/blog/post/nested/chapter/', '/portfolio/example/']) {
  assert.equal(isAdsensePathEligible(path, settings), true, path);
}
for (const path of ['/', '/blog/', '/portfolio/', '/tag/java/', '/category/?name=engineering', '/blog/post/preview/one', '/portfolio/nested/path', '/privacy/', '/404/']) {
  assert.equal(isAdsensePathEligible(path, settings), false, path);
}

const shell = readFileSync(new URL('../sveltekit/src/routes/+layout.svelte', import.meta.url), 'utf8');
assert.match(shell, /<meta name="google-adsense-account" content=\{adsenseSettings.clientId\}/, 'Account metadata stays SSR');
assert.match(shell, /client=\$\{settings.clientId\}/, 'Provider script uses normalized client ID');
assert.match(shell, /isAdsensePathEligible\(page\.url\.pathname, settings\)/, 'No engine-owned ad route list');
// Exercise the registered routing callbacks without loading a real ad provider.
const callbacks = shell.match(/\bbeforeNavigate\(\(navigation\) => \{[\s\S]*?\n\t\}\);\s*afterNavigate\(\(\{ type, to \}\) => \{[\s\S]*?\n\t\}\);/);
assert.ok(callbacks, 'Ad-route navigation callbacks are registered');
const hooks = {};
const actions = [];
let scriptPresent = true;
const origin = 'https://site.example';
runInNewContext(callbacks[0], {
  beforeNavigate: cb => { hooks.before = cb; },
  afterNavigate: cb => { hooks.after = cb; },
  document: { getElementById: id => id === 'adsense-script' && scriptPresent },
  location: { origin, assign: url => actions.push(['assign', url]), reload: () => actions.push(['reload']) },
  isAdEligiblePath: path => isAdsensePathEligible(path, settings),
});

function navigate(type, path, willUnload = false) {
  const event = { type, willUnload, to: path ? { url: new URL(path, origin) } : null, cancel: () => actions.push(['cancel']) };
  hooks.before(event);
  if (!actions.some(([action]) => action === 'cancel')) hooks.after(event);
  return actions.splice(0);
}

assert.deepEqual(navigate('popstate', '/blog/?q=java#results'), [['reload']], 'Back to ad-free route reloads in place');
assert.deepEqual(navigate('popstate', '/blog/post/hello/'), [], 'Forward to eligible route is not rewritten');
assert.deepEqual(navigate('link', '/blog/'), [['cancel'], ['assign', origin + '/blog/']], 'Ordinary links still get a clean document');
assert.deepEqual(navigate('goto', '/privacy/'), [['cancel'], ['assign', origin + '/privacy/']], 'Programmatic navigation still gets a clean document');
assert.deepEqual(navigate('link', '/blog/post/hello/'), []);
assert.deepEqual(navigate('link', '/blog/', true), [], 'An existing document navigation is not intercepted');
assert.deepEqual(navigate('leave', 'https://outside.example/', true), []);
assert.deepEqual(navigate('popstate', null), []);
scriptPresent = false;
assert.deepEqual(navigate('popstate', '/blog/'), []);
assert.deepEqual(navigate('link', '/blog/'), []);

const noindexConfig = {
  seo: {
    noindex_paths: [
      '/thoughts',
      '/blog/post/poem/**',
      '/blog/post/reviving-ideas-with-cursor',
    ],
  },
};
for (const path of ['/thoughts', '/thoughts/', '/blog/post/poem/pandai-kata/', '/blog/post/reviving-ideas-with-cursor/']) {
  assert.equal(isConfiguredNoindexPath(path, noindexConfig), true, `Expected noindex match for ${path}`);
}
for (const path of ['/', '/blog/', '/blog/post/java-ui-test-automation-guide/']) {
  assert.equal(isConfiguredNoindexPath(path, noindexConfig), false, `Expected indexable path ${path}`);
}

const metadataBuilder = readFileSync(new URL('./build-metadata.js', import.meta.url), 'utf8');
assert.doesNotMatch(metadataBuilder, /"Disallow:\s*\/gallery"/, 'robots.txt must not block /gallery from noindex discovery');
assert.match(metadataBuilder, /isConfiguredNoindexPath\(`\/blog\/post\/\$\{post\.slug\}\/`/, 'RSS/Atom feeds filter seo.noindex_paths posts');

const markdownRenderer = readFileSync(new URL('../sveltekit/src/lib/markdown.ts', import.meta.url), 'utf8');
assert.doesNotMatch(markdownRenderer, /url\.origin\}\/favicon\.ico/, 'External links must not hotlink cross-origin /favicon.ico images');
assert.match(markdownRenderer, /function ensureHighlightStyles\(/, 'Highlight.js theme CSS loads conditionally inside initHighlight');
assert.doesNotMatch(shell, /<link\s+id="hljs-dark"/, 'Layout head must not emit render-blocking highlight.js stylesheets');
assert.match(shell, /scheduleFireflies\(\)/, 'Fireflies ambient layer is lazy-loaded on interaction or post-load idle');

console.log('Optional AdSense configuration, legacy compatibility, SEO hygiene and per-site paths verified.');

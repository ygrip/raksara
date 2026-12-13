// src/routes/+page.ts
import { loadHomeBundle, loadGallery, loadImageManifest, loadPortfolio, loadThoughts, loadHomePageConfig, loadPages } from '$lib/metadata';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
  const [parentData, bundle, homePageConfig] = await Promise.all([
    parent(),
    loadHomeBundle(fetch).catch(() => null),
    loadHomePageConfig(fetch).catch(() => null),
  ]);

  // Prefer the slimmed home-bundle payload; fall back to individual files only
  // when a partial test fixture or older metadata bundle omits them.
  const [gallery, portfolio, thoughts, imageManifest, profile] = await Promise.all([
    bundle?.gallery !== undefined ? bundle.gallery : loadGallery(fetch).catch(() => []),
    bundle?.portfolio !== undefined ? bundle.portfolio : loadPortfolio(fetch).catch(() => []),
    bundle?.thoughts !== undefined ? bundle.thoughts : loadThoughts(fetch).catch(() => []),
    bundle?.imageManifest !== undefined ? bundle.imageManifest : loadImageManifest(fetch).catch(() => null),
    bundle?.profile !== undefined
      ? bundle.profile
      : loadPages(fetch).then((pages) => pages.find((entry) => entry.slug === 'profile') ?? null).catch(() => null),
  ]);

  const mergedBundle = bundle
    ? { ...bundle, config: bundle.config ?? parentData.config, portfolio, thoughts }
    : null;
  return { bundle: mergedBundle, gallery, imageManifest, homePageConfig, profile };
};

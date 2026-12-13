// PUSAKA_BASE_URL=http://localhost:5173 node scripts/test-pusaka-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.PUSAKA_BASE_URL ?? 'http://localhost:5173';
const widths = [320, 390, 768, 769, 1023, 1024, 1440];
async function checkComponents(page) {
  await page.goto(new URL('/blog/post/pi-companion-remote-control-for-pi/', base).href);
  const toc = page.locator('.toc-block').first();
  await toc.locator('.toc-branch .toc-branch').first().waitFor();
  const links = toc.locator('a');
  assert.equal(await toc.locator('a > svg.toc-marker[aria-hidden=true]').count(), await links.count());
  assert.ok(await links.evaluateAll(nodes => nodes.every(link => document.getElementById(decodeURIComponent(link.hash.slice(1))))));
  const toggle = toc.locator('.toc-toggle-btn');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');

  await page.goto(new URL('/doc/progress/', base).href);
  const milestones = page.locator('.rk-milestones').first();
  await milestones.locator('summary').click();
  assert.ok(await milestones.locator('li').first().isVisible());
  await page.goto(new URL('/doc/chart/', base).href);
  const data = page.locator('.rk-chart-data').first();
  await data.locator('summary').click();
  assert.ok(await data.locator('li').first().isVisible());

  await page.goto(new URL('/thoughts/', base).href);
  await page.locator('.dir-search-input').fill('no-match-7f682');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.locator('.thought-card').first().waitFor();
  await page.goto(new URL('/gallery/', base).href);
  await page.waitForFunction(() => document.body.classList.contains('sidebar-ready'));
  const photo = page.locator('button.gallery-card-img').first();
  await photo.press('Space');
  const lightbox = page.locator('.gallery-lightbox-overlay');
  await lightbox.waitFor();
  await page.waitForURL(/\/gallery\/[^/]+\/?$/);
  await page.keyboard.press('Escape');
  await page.waitForURL(/\/gallery\/?$/);
  await page.waitForFunction(() => !document.querySelector('.gallery-lightbox-overlay'));
  assert.equal(await page.evaluate(() => document.body.classList.contains('gallery-lightbox-open')), false);
}

const browser = await chromium.launch();
const errors = [];

async function checkWidths(page, selector, centered = false) {
  await page.locator(selector).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    // Let the responsive sidebar and floating companion settle after resizing.
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 2500 });
    const dimensions = await page.locator(selector).first().evaluate(el => {
      const frame = el.getBoundingClientRect();
      const rail = el.closest('.page-content').getBoundingClientRect();
      return {
        offset: (frame.left + frame.right - rail.left - rail.right) / 2,
        overflow: document.documentElement.scrollWidth - innerWidth
      };
    });
    const description = `${selector} at ${width}px`;
    assert.equal(dimensions.overflow, 0, `page overflow: ${description}`);
    if (centered) assert(Math.abs(dimensions.offset) <= 1, `off center: ${description}`);
    if (selector === '.profile-card' && width <= 768) {
      const portrait = await page.locator('.profile-avatar-wrap').boundingBox();
      const title = await page.locator('.profile-info h1').boundingBox();
      const share = await page.locator('.profile-card-share button').boundingBox();
      assert(portrait.y + portrait.height <= title.y, `portrait overlaps title: ${description}`);
      assert(share.y + share.height <= title.y, `share overlaps title: ${description}`);
    }
  }
}

async function checkAlbum(page) {
  const album = page.locator('.gallery-album').first();
  await album.scrollIntoViewIfNeeded();
  const images = await album.locator('img').evaluateAll(async nodes => {
    await Promise.all(nodes.map(img => img.decode()));
    return nodes.map(img => img.currentSrc);
  });
  assert(images.length > 1 && new Set(images).size === images.length, 'distinct album prints');
  const active = album.locator('[aria-pressed=true]');
  const initial = await active.getAttribute('aria-label');
  await album.getByRole('button', { name: 'Next photo' }).click();
  assert.notEqual(await active.getAttribute('aria-label'), initial);
  await album.getByRole('button', { name: 'Previous photo' }).press('Enter');
  assert.equal(await active.getAttribute('aria-label'), initial);
  await page.setViewportSize({ width: 390, height: 840 });
  const prints = album.locator('.prints');
  await prints.dispatchEvent('touchstart', { touches: [{ identifier: 0, clientX: 240, clientY: 200 }] });
  await prints.dispatchEvent('touchend', { changedTouches: [{ identifier: 0, clientX: 80, clientY: 205 }] });
  assert.notEqual(await active.getAttribute('aria-label'), initial, 'swipe selects next print');
  const duration = await active.evaluate(el => parseFloat(getComputedStyle(el).transitionDuration));
  assert(duration < .001, 'reduced motion suppresses the print transition');
}

async function checkArchive(page) {
  const cards = page.locator('.timeline .portfolio-card');
  const first = await cards.first().locator('.portfolio-card-title').innerText();
  await page.fill('#dir-search', first);
  assert.equal(await cards.first().locator('.portfolio-card-title').innerText(), first);
  await page.fill('#dir-search', 'zz-no-matching-project-zz');
  assert.equal(await cards.count(), 0);
  await page.fill('#dir-search', '');
  await page.selectOption('#dir-sort', 'az');
  const title = await cards.first().locator('.portfolio-card-title').innerText();
  assert.equal(await page.locator('.timeline-year-label').first().innerText(), title[0].toUpperCase());
  const stage = page.locator('.project-stage').first();
  assert.equal(await stage.evaluate(el => getComputedStyle(el).animationName), 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await stage.evaluate(el => getComputedStyle(el).animationName), 'project-depth');
}

try {
  const page = await browser.newPage({ reducedMotion: 'reduce', hasTouch: true });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('/profile/', base).href);
  await checkWidths(page, '.profile-card', true);
  await page.goto(new URL('/about/', base).href);
  await checkWidths(page, '.docs-frame', true);
  await page.goto(base);
  await checkWidths(page, '.gallery-album');
  await checkAlbum(page);
  await page.goto(new URL('/portfolio/', base).href);
  await checkWidths(page, '.timeline-item');
  await checkArchive(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await checkComponents(page);
  assert.deepEqual(errors, []);
  console.log('Profile, documentation, gallery and portfolio browser checks passed.');
} finally {
  await browser.close();
}

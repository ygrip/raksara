// Run against a production preview: AKSA_BASE_URL=http://127.0.0.1:4173 node scripts/test-aksa-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.AKSA_BASE_URL ?? 'http://127.0.0.1:4173';
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
const errors = [];
const modelRequests = [];
try {
	for (const width of [1280, 390]) {
		const page = await browser.newPage({ viewport: { width, height: 820 }, hasTouch: true });
		page.setDefaultTimeout(12000);
		page.on('pageerror', error => errors.push(error.message));
		await page.route('**/*', route => {
			const url = new URL(route.request().url());
			const localSQLite = url.origin === new URL(base).origin && /\/sqlite3(?:-[\w-]+)?\.wasm$/.test(url.pathname);
			if (!localSQLite && /huggingface|\.onnx|\.wasm|(?:summary|semantic)\.worker/.test(url.href)) {
				modelRequests.push(url.href);
				return route.abort();
			}
			if (url.origin !== new URL(base).origin) return route.abort();
			return route.continue();
		});
		await page.goto(base, { waitUntil: 'domcontentloaded' });
		const owl = page.locator('.aksa-launch');
		await owl.waitFor();
		const bubble = page.getByRole('region', { name: 'Ask Aksa' });
		const question = bubble.getByRole('textbox');
		const options = bubble.getByRole('button', { name: 'More options' });
		const open = async () => {
			await owl.tap();
			await question.waitFor();
			await options.waitFor();
			const mic = bubble.getByRole('button', { name: 'Dictate a question' });
			assert.equal(await bubble.getByRole('button').count(), 1 + await mic.count());
			assert((await bubble.boundingBox()).height < 82);
			assert(await question.evaluate(node => node === document.activeElement));
			assert.equal(await page.locator('dialog[open], #sidebar .aksa-nav, #aksa-tools').count(), 0);
		};
		const ask = async text => {
			await question.fill(text);
			await question.press('Enter');
		};
		const hero = await page.locator('.home-hero-visual').boundingBox();
		assert(Math.abs(hero.height / hero.width - 1.1) < 0.01);
		if (width === 1280) assert(hero.width >= 400);
		await owl.locator('canvas').waitFor();
		await open();
		await ask('Who is Yunaz?');
		await bubble.locator('details[open] a[href="/profile/"]').waitFor();
		await ask('Where can I find posts about Atlas?');
		await bubble.getByRole('link', { name: /atlas/i }).first().waitFor();
		await page.locator('[data-mood="Reading"]').waitFor();
		await page.waitForFunction(() => document.querySelector('.aksa-launch')?.dataset.mood === 'Playful');
		await options.click();
		assert.equal(await bubble.getByRole('button', { name: /Settings|Fly|Switch side|Hide Aksa|Play with Aksa/ }).count(), 0);
		await bubble.getByText('Smarter search', { exact: false }).first().click();
		const smart = page.getByRole('dialog', { name: 'Smarter search' });
		await smart.getByRole('button', { name: 'Enable smarter search' }).waitFor();
		await question.waitFor({ state: 'hidden' });
		await page.keyboard.press('Escape');
		await smart.waitFor({ state: 'hidden' });
		await open();
		await options.click();
		assert.deepEqual(modelRequests, []);
		await bubble.getByRole('button', { name: 'Sound off' }).click();
		await bubble.getByRole('button', { name: 'Sound on' }).waitFor();
		await bubble.getByRole('button', { name: 'Quiet mode' }).click();
		await bubble.getByRole('button', { name: 'Sound off' }).waitFor();
		await bubble.getByRole('button', { name: 'Quiet mode' }).click();
		await page.keyboard.press('Escape');
		await question.waitFor({ state: 'hidden' });
		// Move focus off the owl; autonomous play never moves a keyboard target.
		await page.locator('.home-hero h1').click();
		assert.equal(await page.evaluate(() => scrollY), 0);
		const primary = page.locator('.home-hero-actions .home-btn-primary');
		if (width === 390) await page.evaluate(() => scrollTo({ top: 340, behavior: 'instant' }));
		await owl.locator('.crack').waitFor();
		const buttonBox = await primary.boundingBox();
		assert(await primary.evaluate(node => {
			const rect = node.getBoundingClientRect();
			return node.contains(document.elementFromPoint(rect.right - 35, rect.top + 8));
		}));
		await page.locator('.aksa-launch.sleeping').waitFor();
		assert.deepEqual(await primary.boundingBox(), buttonBox);
		const asleep = await owl.boundingBox();
		assert(asleep.width >= 90);
		assert(Math.abs(asleep.y + asleep.height - buttonBox.y) < 3);
		await primary.evaluate(node => scrollBy({ top: node.getBoundingClientRect().top - 50, behavior: 'instant' }));
		await page.locator('.aksa-launch.flying').waitFor();
		await page.locator('.aksa-launch.perched:not(.flying)').waitFor();
		assert(await owl.evaluate(node => {
			const rect = node.getBoundingClientRect();
			const underneath = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom + 12);
			return rect.top > 70 && rect.bottom < innerHeight && !!underneath?.closest('.post-card');
		}));
		await owl.focus();
		const before = await owl.boundingBox();
		await page.keyboard.press('ArrowLeft');
		assert((await owl.boundingBox()).x < before.x);
		await page.keyboard.press('Enter');
		await ask('search for atlas');
		await bubble.getByText('Open site search', { exact: false }).click();
		await page.locator('.search-result-item').first().waitFor();
		await page.locator('.aksa-launch.searching[data-mood="Reading"]').waitFor();
		assert.equal(await owl.getAttribute('tabindex'), '-1');
		assert.equal(await page.locator('#search-overlay-input').inputValue(), 'atlas');
		assert.equal(await page.locator('.search-result-meta').filter({ hasText: '/100 relevance' }).count(), 0);
		const rim = await page.locator('.search-overlay-content').boundingBox();
		const reading = await owl.boundingBox();
		assert(Math.abs(reading.y + reading.width * 0.79 - rim.y) < 2, 'talons rest on the search rim');
		await page.keyboard.press('Escape');
		await page.waitForFunction(() => document.activeElement?.matches('.aksa-launch'));
		await open();
		await options.click();
		await bubble.getByText('Explore', { exact: true }).click();
		await bubble.locator('.heading').first().click();
		await page.locator('.aksa-target:focus').waitFor();
		await open();
		await ask('open portfolio');
		await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/portfolio');
		await page.goto(new URL('/blog/post/building-atlas-nusantara/', base).href);
		await open();
		await options.click();
		await bubble.getByText('Summarize', { exact: true }).click();
		await bubble.getByText('Optional local AI', { exact: false }).click();
		await bubble.getByText('Allow download and summarize').waitFor();
		assert.deepEqual(modelRequests, []);
		assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
		await page.keyboard.press('Escape');
		await page.getByRole('button', { name: 'Enter reading mode' }).click();
		await page.locator('.aksa-launch[data-form="Bookmark"]').waitFor();
		await page.getByRole('button', { name: 'Exit reading mode' }).click();
		await page.locator('.aksa-launch[data-form="Full"]').waitFor();
		if (width === 390) {
			await page.setViewportSize({ width: 320, height: 820 });
			await page.emulateMedia({ reducedMotion: 'reduce' });
			await page.goto(`${base}/blog/`);
			await owl.waitFor();
			const header = await page.locator('.mobile-header').boundingBox();
			const resting = await owl.boundingBox();
			assert(resting.y >= header.y + header.height);
			const controls = await page.locator('.dir-controls').boundingBox();
			assert(resting.y + resting.height <= controls.y || resting.y >= controls.y + controls.height);
			await page.keyboard.press('/');
			const field = page.locator('#search-overlay-input');
			await field.fill('atlas');
			const row = await page.locator('.search-overlay-header').boundingBox();
			const close = await page.locator('button.search-kbd').boundingBox();
			assert(close.x + close.width < row.x + row.width - 6);
			await page.keyboard.press('Escape');
			await field.waitFor({ state: 'hidden' });
		}
		await page.close();
	}
	assert.deepEqual(errors, []);
	console.log('Aksa desktop and mobile checks passed. No AI assets requested.');
} finally {
	await browser.close();
}

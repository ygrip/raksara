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
			if (/huggingface|\.onnx|\.wasm|summary\.worker/.test(url.href)) {
				modelRequests.push(url.href);
				return route.abort();
			}
			if (url.origin !== new URL(base).origin) return route.abort();
			return route.continue();
		});
		await page.goto(base, { waitUntil: 'domcontentloaded' });
		const owl = page.locator('.aksa-launch');
		await owl.waitFor();
		assert.equal(await page.locator('dialog canvas').count(), 0);
		await owl.tap();
		const panel = page.locator('dialog[open]');
		const input = panel.locator('#aksa-input');
		await input.fill('search for atlas');
		await input.press('Enter');
		await page.locator('.search-result-item').first().waitFor();
		assert.equal(await page.locator('#search-overlay-input').inputValue(), 'atlas');
		await page.keyboard.press('Escape');
		await page.waitForFunction(() => document.activeElement?.matches('.aksa-launch'));
		await owl.tap();
		await panel.getByText('Explore', { exact: true }).click();
		await panel.locator('.heading').first().click();
		assert(await page.locator('.aksa-target:focus').count());
		await owl.tap();
		await panel.getByText('Play', { exact: true }).click();
		await panel.locator('canvas').waitFor();
		for (const form of ['Bookmark', 'Orb', 'Droplet', 'Guide', 'Bubble', 'Mini', '60px', 'Full']) {
			await panel.getByRole('combobox', { name: 'Form' }).selectOption(form);
		}
		await panel.getByRole('combobox', { name: 'Expression' }).selectOption('Traveling');
		await panel.getByText('Ripple').click();
		assert(await panel.locator('.wave').count());
		assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
		await panel.getByLabel('Close Aksa').click();
		if (width === 390) {
			await page.locator('.sidebar-toggle').click();
			await page.locator('.aksa-nav').click();
			await input.waitFor();
			await page.keyboard.press('Escape');
			await page.waitForFunction(() => document.activeElement?.matches('.sidebar-toggle'));
		}
		await owl.tap();
		await input.fill('open portfolio');
		await input.press('Enter');
		await page.waitForURL(/\/portfolio\/?$/);
		await page.goto(new URL('/blog/post/building-atlas-nusantara/', base).href);
		await owl.tap();
		await panel.getByText('Summary', { exact: true }).click();
		await panel.getByText('Optional local AI', { exact: false }).click();
		await panel.getByText('Allow download and summarize').waitFor();
		assert.deepEqual(modelRequests, []);
		await panel.getByText('Companion settings').click();
		await panel.getByText('Hide Aksa').click();
		await page.reload();
		await page.locator('.aksa-nav').waitFor({ state: 'attached' });
		assert.equal(await owl.count(), 0);
		await page.close();
	}
	assert.deepEqual(errors, []);
	console.log('Aksa desktop and mobile checks passed. No AI assets requested.');
} finally {
	await browser.close();
}

import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.AKSA_BASE_URL ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
try {
	const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
	page.setDefaultTimeout(8000);
	await page.route('**/*', route => {
		if (route.request().url().startsWith(base)) return route.continue();
		return route.abort();
	});
	const owl = page.locator('.aksa-launch');
	const bubble = page.locator('.thought');
	const input = bubble.getByRole('textbox');
	const errors = [];
	page.on('pageerror', error => errors.push(error.message));
	async function visit(path) {
		await page.goto(new URL(path, base).href, { waitUntil: 'domcontentloaded' });
		await owl.waitFor();
	}
	async function ask(text) {
		if (!await input.isVisible()) await owl.click();
		await input.fill(text);
		await input.press('Enter');
	}
	await visit('/');
	await ask('enter reading mode');
	await bubble.getByText(/not on this page/).waitFor();
	await ask('change theme to light');
	await ask('how do I switch to dark mode?');
	assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
	await bubble.getByRole('button', { name: 'Dark mode' }).click();
	assert.equal(await page.evaluate(() => localStorage.getItem('raksara-theme')), 'dark');
	await ask('what is yunaz github?');
	const links = bubble.locator('.reference > a');
	await links.first().waitFor();
	assert.equal(await links.first().getAttribute('href'), 'https://github.com/ygrip');
	await bubble.getByLabel('Filter links').selectOption('Repository');
	assert((await links.evaluateAll(nodes => nodes.map(node => node.href))).every(href => /^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(href)));
	await bubble.getByRole('button', { name: 'Expand answer' }).press('Enter');
	await bubble.getByRole('button', { name: 'Restore answer size' }).press('Enter');
	await ask('how does the chart component work?');
	await bubble.locator('details[open] a[href="/doc/chart/"]').waitFor();
	for (const [route, term, order, expected] of [
		['/blog/', 'Java', 'oldest', 'oldest'], ['/blog/dir/poem/', 'love', 'A to Z', 'az'],
		['/gallery/', 'testara', 'latest', 'latest'], ['/portfolio/', 'Atlas', 'Z-A', 'za'],
		['/thoughts/', 'AI', 'terlama', 'oldest'], ['/tags/', 'sveltekit', 'least used', 'least'],
		['/categories/', 'engineering', 'most used', 'popular'], ['/documentation/', 'carousel']
	]) {
		await visit(route);
		await ask('filter by ' + term);
		const field = page.locator('#content input[type=search]').first();
		assert.equal(await field.inputValue(), term, route);
		if (route === '/tags/') await page.locator('mark.taxonomy-match').first().waitFor();
		if (route === '/portfolio/') assert.equal(await page.locator('.portfolio-card').count(), 1);
		if (order) {
			await ask('sort by ' + order);
			const sort = page.locator('.dir-sort-select');
			assert.equal(await sort.inputValue(), expected, route);
			await ask('set dropdown to not-an-option');
			assert.equal(await sort.inputValue(), expected, route);
			await bubble.getByRole('group', { name: 'Sort this page' }).getByText('A → Z').click();
			assert.equal(await sort.inputValue(), 'az');
		}
		await ask('clear filter');
		assert.equal(await field.inputValue(), '');
	}
	await visit('/blog/post/building-atlas-nusantara/');
	await ask('masuk mode baca');
	await page.locator('body.reading-mode .aksa-launch[data-form="Bookmark"]').waitFor();
	assert.equal(await page.evaluate(() => sessionStorage.getItem('readingMode')), '1');
	await ask('exit read mode');
	await page.locator('body:not(.reading-mode) .aksa-launch[data-form="Full"]').waitFor();
	assert.equal(await page.evaluate(() => sessionStorage.getItem('readingMode')), '0');
	assert.deepEqual(errors, []);
	console.log('Aksa commands, sources, link filters, sizing, eight listings and reading mode passed.');
} finally {
	await browser.close();
}

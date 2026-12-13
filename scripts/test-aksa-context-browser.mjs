import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.AKSA_BASE_URL ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch();
try {
	for (const [width, theme] of [[390, 'light'], [1280, 'dark']]) {
		const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
		page.setDefaultTimeout(8000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		await page.addInitScript(value => localStorage.setItem('raksara-theme', value), theme);
		await page.goto(base);
		await page.locator('.aksa-launch').click();
		const box = page.locator('.thought');
		const question = box.getByRole('textbox');
		const links = box.locator('[data-result]');
		async function ask(query) {
			await question.fill(query);
			await question.press('Enter');
			await box.locator('.answer-sheet').waitFor();
			assert.equal(await box.locator(':scope > a[data-result]').count(), 0);
			assert.doesNotMatch(await box.innerText(), /\/100 relevance/);
			assert(await box.evaluate(node => node.scrollWidth <= node.clientWidth));
		}
		await ask('what are yunaz project');
		await box.getByText('By category').click();
		await box.getByRole('button', { name: /^testing/ }).click();
		assert.equal(await box.locator('.distribution [aria-pressed=true]').count(), 1);
		await box.getByRole('button', { name: /^testing/ }).click();
		await box.getByRole('searchbox').fill('Raksara');
		assert.equal(await links.first().getAttribute('href'), '/portfolio/raksara/');
		await ask('when yunaz born?');
		assert.match(await box.innerText(), /couldn’t verify a birth date/);
		assert.equal(await links.getAttribute('href'), '/profile/');
		await ask('Who is Yunaz?');
		await ask('When was he born?');
		assert.match(await box.innerText(), /couldn’t verify a birth date/);
		await ask('compare Testara and Raksara');
		assert.deepEqual(await links.evaluateAll(nodes => nodes.map(node => node.pathname)), ['/portfolio/testara/', '/portfolio/raksara/']);
		await ask('latest posts');
		const dates = await box.locator('time').allTextContents();
		assert(dates.length > 1);
		assert.deepEqual(dates, [...dates].sort().reverse());
		await ask('how does the chart component work?');
		assert.equal(await box.getByRole('link', { name: 'Syntax' }).getAttribute('href'), '/doc/chart/#syntax');
		await ask('Apa itu Raksara?');
		assert.equal(await links.getAttribute('href'), '/portfolio/raksara/');
		await question.fill('open first result');
		await question.press('Enter');
		await page.waitForURL(url => url.pathname === '/portfolio/raksara/');
		assert.deepEqual(errors, []);
		await page.close();
		console.log(`${width}px ${theme}: contextual answers, controls, sources and ordinal navigation passed`);
	}
	const fallback = await browser.newPage({ reducedMotion: 'reduce' });
	await fallback.route('**/metadata/answer-sources.json*', route => route.fulfill({ status: 503 }));
	await fallback.goto(base);
	await fallback.locator('.aksa-launch').click();
	const box = fallback.locator('.thought');
	await box.getByRole('textbox').fill('Raksara');
	await box.getByRole('textbox').press('Enter');
	await box.locator('a[data-result]').first().waitFor();
	assert.equal(await box.locator('.answer-sheet').count(), 0);
	assert.doesNotMatch(await box.innerText(), /\/100 relevance/);
	console.log('Missing answer sources fall back to ranked results');
} finally {
	await browser.close();
}

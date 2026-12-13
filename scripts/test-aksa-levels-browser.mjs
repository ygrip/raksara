import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.AKSA_BASE_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch();
try {
	const page = await browser.newPage({ viewport: { width: 320, height: 720 }, reducedMotion: 'reduce' });
	page.setDefaultTimeout(7000);
	const errors = [];
	page.on('pageerror', error => errors.push(error.message));
	await page.addInitScript(() => {
		window.requests = [];
		window.searchRequests = [];
		const NativeWorker = Worker;
		window.Worker = class extends NativeWorker {
			constructor(url, options) {
				if (String(url).includes('semantic.worker')) {
					return {
						postMessage(data) {
							window.searchRequests.push(data);
							if (data.cache) {
								window.indexed = data.pages.find(page => page.href === '/portfolio/raksara/');
								this.onmessage({ data: { ready: true } });
								return;
							}
							const { title, section, href, passages } = window.indexed;
							this.onmessage({ data: { id: data.id, results: [{ title, section, href, score: 0.88, excerpt: passages[1] }] } });
						},
						terminate() {}
					};
				}
				if (!String(url).includes('answer.worker')) return new NativeWorker(url, options);
				return {
					postMessage(data) {
						window.requests.push(data);
						if (window.paused) {
							this.onmessage({ data: { progress: 37 } });
							return;
						}
						if (data.type === 'load') this.onmessage({ data: { ready: true } });
						else this.onmessage({ data: { id: data.id, text: window.reply } });
					},
					terminate() { window.stopped = true; }
				};
			}
		};
	});
	await page.goto(base);
	const owl = page.locator('.aksa-launch');
	const box = page.locator('.thought');
	const dialog = page.getByRole('dialog', { name: 'Smarter search' });
	async function settings() {
		if (!await box.isVisible()) await owl.click();
		await box.getByRole('button', { name: 'More options' }).click();
		await box.getByRole('button', { name: /Smarter search/ }).click();
		await dialog.waitFor();
	}
	async function ask(query) {
		const question = box.getByRole('textbox');
		await question.fill(query);
		await question.press('Enter');
		await box.locator('.answer-sheet').waitFor();
	}
	await settings();
	const labels = await dialog.innerText();
	for (const size of ['0 MB', '163 MB', '448 MB', '576 MB']) assert(labels.includes(size));
	assert(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth));
	assert.deepEqual(await page.evaluate(() => window.requests), []);
	await dialog.getByRole('button', { name: /Download Qwen3/ }).click();
	await dialog.waitFor({ state: 'hidden' });
	await page.getByText('Qwen3 is ready. Local answers are on.').waitFor();
	await owl.click();
	await page.evaluate(() => { window.reply = 'Raksara is a SvelteKit publishing engine.'; });
	await ask('What is Raksara?');
	await box.getByText('Local AI · Check the sources').waitFor();
	assert.equal(await box.locator('a[data-result]').getAttribute('href'), '/portfolio/raksara/');
	await page.evaluate(() => { window.reply = 'Raksara uses SvelteKit and was founded in 1842.'; });
	await ask('How does it work?');
	assert.doesNotMatch(await box.innerText(), /1842|Local AI/);
	await ask('when yunaz born?');
	assert.match(await box.innerText(), /couldn’t verify a birth date/);
	const calls = await page.evaluate(() => window.requests);
	assert.equal(calls.length, 3);
	assert.equal(calls[0].cachedOnly, false);
	assert.match(calls[1].passages[0], /Raksara/);
	assert.match(calls[2].question, /Raksara/);
	await settings();
	assert.equal(await page.evaluate(() => window.searchRequests.length), 0);
	assert(calls[0].sample.length > 0);
	await dialog.getByRole('button', { name: /Add MiniLM/ }).click();
	await page.getByText('Combined answers are ready.').waitFor();
	await owl.click();
	await page.evaluate(() => { window.reply = 'UNKNOWN'; });
	await ask('mekanisme penerbitan multibahasa');
	const hybrid = await page.evaluate(() => ({
		loads: window.requests.filter(request => request.type === 'load').length,
		prepared: window.indexed.passages[1],
		context: window.requests.at(-1).passages[0],
		queries: window.searchRequests.map(request => request.query)
	}));
	assert.equal(hybrid.loads, 1);
	assert(hybrid.context.includes(hybrid.prepared));
	assert.deepEqual(hybrid.queries, [undefined, 'mekanisme penerbitan multibahasa']);
	assert.doesNotMatch(await box.innerText(), /UNKNOWN|Local AI/);
	await ask('Compare Raksara and Testara');
	await ask('Which one is for testing?');
	const follow = await page.evaluate(() => window.requests.at(-1));
	assert.match(follow.question, /Raksara vs Testara/);
	assert.equal(follow.passages.length, 2);
	await settings();
	await dialog.getByRole('button', { name: /Use basic/ }).click();
	assert(await page.evaluate(() => window.stopped));
	await page.evaluate(() => { window.paused = true; });
	await dialog.getByRole('button', { name: /Use saved Qwen3/ }).click();
	assert.equal(await page.evaluate(() => window.requests.at(-1).cachedOnly), true);
	const badge = page.locator('.badge.downloading');
	await badge.getByText('37%').waitFor();
	assert((await badge.boundingBox()).y < (await owl.boundingBox()).y);
	await badge.click();
	await dialog.getByRole('button', { name: 'Cancel and delete' }).click();
	await dialog.getByText('Answer model removed.').waitFor();
	assert.deepEqual(errors, []);
	console.log('Capability selection, explicit consent, cited output, follow-ups, fallback, cached-only restart and cancellation passed with a fixture worker.');
} finally { await browser.close(); }

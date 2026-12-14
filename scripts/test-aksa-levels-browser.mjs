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
						if (window.holdGeneration && data.question) {
							window.finishAnswer = () => this.onmessage({ data: { id: data.id, text: 'Raksara is a SvelteKit publishing engine.' } });
							return;
						}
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
	await page.evaluate(() => { window.holdGeneration = true; });
	const counts = () => page.evaluate(() => [window.requests.length, window.searchRequests.length]);
	const before = await counts();
	for (const question of ['who is yunaz', 'Siapa Yunaz?', 'Who is Yunaz Gilang Ramadhan?']) {
		await ask(question);
		assert.match(await box.innerText(), /software QA/);
		assert.equal(await box.locator('a[data-result]').getAttribute('href'), '/profile/');
		assert.deepEqual(await counts(), before);
	}
	const published = await page.evaluate(async () => {
		const pages = await (await fetch('/metadata/answer-sources.json')).json();
		return pages.filter(item => item.section === 'portfolio' && item.date)
			.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
	});
	const projectLinks = () => box.locator('a[data-result]').evaluateAll(nodes => nodes.map(node => node.pathname));
	const paths = published.map(item => `/portfolio/${item.slug}/`);
	await ask('show me his latest project');
	assert.deepEqual(await projectLinks(), paths.slice(0, 1));
	assert((await box.innerText()).includes(published[0].date));
	const visibleAnswer = await box.locator('.response, .answer-sheet').allInnerTexts();
	assert.equal(visibleAnswer.join(' ').split(published[0].title).length - 1, 1);
	await box.locator('.history summary').click();
	await box.locator('.history').getByText('who is yunaz', { exact: true }).first().waitFor();
	await box.locator('.history summary').click();
	await ask('What does it do?');
	assert.deepEqual(await projectLinks(), paths.slice(0, 1));
	await ask('What came before that?');
	assert.deepEqual(await projectLinks(), paths.slice(1, 2));
	await ask('show me his 3 latest projects');
	assert.deepEqual(await projectLinks(), paths.slice(0, 3));
	await ask('What about the second one?');
	assert.deepEqual(await projectLinks(), paths.slice(1, 2));
	await ask('Tampilkan proyek terbarunya');
	assert.deepEqual(await projectLinks(), paths.slice(0, 1));
	assert.deepEqual(await counts(), before);
	await ask('What is Raksara?');
	assert.match(await box.innerText(), /SvelteKit/);
	await page.waitForFunction(() => Boolean(window.finishAnswer));
	await ask('who is yunaz');
	await page.evaluate(() => window.finishAnswer());
	await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
	assert.match(await box.innerText(), /software QA/);
	assert.doesNotMatch(await box.innerText(), /Local AI|Writing from published sources/);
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

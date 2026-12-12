import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.AKSA_BASE_URL ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
try {
	for (const supported of [true, false]) {
		const page = await browser.newPage({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
		page.setDefaultTimeout(8000);
		await page.route('**/*', route => {
			if (route.request().url().startsWith(base)) return route.continue();
			return route.abort();
		});
		await page.addInitScript(enabled => {
			class Dictation {
				start() { window.session = this; }
				abort() { window.session = undefined; }
			}
			window.SpeechRecognition = undefined;
			window.webkitSpeechRecognition = undefined;
			const playback = {
				speak(speech) { window.spoken = speech.text; },
				cancel() { window.spoken = ''; }
			};
			if (enabled) window.webkitSpeechRecognition = Dictation;
			else playback.speak = undefined;
			Object.defineProperty(window, 'speechSynthesis', { value: playback });
		}, supported);
		await page.goto(base, { waitUntil: 'domcontentloaded' });
		const bubble = page.locator('.thought');
		const button = name => bubble.getByRole('button', { name, exact: true });
		const field = bubble.getByRole('textbox');
		await page.locator('.aksa-launch').click();
		await field.waitFor();
		const mic = button('Dictate a question');
		assert.equal(await page.evaluate(() => window.session || window.spoken), undefined);
		if (supported) {
			await mic.click();
			assert.equal(await page.evaluate(() => window.session), undefined);
			await button('Start dictation').click();
			await button('Stop listening').click();
			assert.equal(await page.evaluate(() => window.session), undefined);
			await mic.click();
			await page.evaluate(() => window.session.onerror({ error: 'not-allowed' }));
			await bubble.getByText(/access denied/).waitFor();
			await mic.click();
			await page.evaluate(() => window.session.onresult({ resultIndex: 0, results: [[{ transcript: 'switch to light mode' }]] }));
			assert.equal(await field.inputValue(), 'switch to light mode');
			assert.equal(await page.evaluate(() => localStorage.getItem('raksara-theme')), null);
		} else {
			assert.equal(await mic.count(), 0);
			await field.fill('switch to light mode');
		}
		await field.press('Enter');
		await bubble.getByText(/now in light mode/).waitFor();
		assert.equal(await bubble.evaluate(node => node.scrollWidth - node.clientWidth), 0);
		const read = button('Read answer aloud');
		if (supported) {
			await read.click();
			assert.match(await page.evaluate(() => window.spoken), /light mode/);
			await button('Stop reading').click();
			await read.click();
			await button('Close conversation').click();
			assert.equal(await page.evaluate(() => window.spoken), '');
			await page.locator('.aksa-launch').click();
			await mic.click();
			await button('Start dictation').click();
			await page.keyboard.press('Escape');
			await bubble.waitFor({ state: 'hidden' });
			assert.equal(await page.evaluate(() => window.session), undefined);
		} else assert.equal(await read.count(), 0);
		await page.close();
	}
	console.log('Voice fixtures passed: consent, cancellation, denial, review, read aloud, cleanup and unsupported browsers.');
} finally {
	await browser.close();
}

<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount, tick } from 'svelte';
	import { command, localDestinations, reveal, sections, type Destination } from './commands';
	import { type Match, semantic } from './semantic.svelte';
	import { localAnswers, restoreLevel, synthesize } from './capability.svelte';
	import { contentLinks, highlightText, publicPath, scrollPage } from './page-actions';
	import { withContext } from './context';
	import { directAnswer } from './conversation';
	import { evidence, type Evidence } from './evidence';
	import { rankedSearch } from './rank';
	import { requestReadingMode } from '$lib/reading-mode';
	import { applyListing, type sortChoices } from './listing';
	import { createVoice } from './voice.svelte';
	import LocalSummary from './LocalSummary.svelte';

	let { owl, nav, setTheme, dismiss, guide, smarter, openSearch, sound, toggleSound, quiet, toggleQuiet, mood = $bindable() }: {
		setTheme: (mode: 'dark' | 'light') => void;
		owl: HTMLButtonElement; nav: Destination[]; dismiss: () => void;
		smarter: () => void; guide: (node: HTMLElement) => void; openSearch: (query: string) => void;
		mood: string; sound: boolean; toggleSound: () => void; quiet: boolean; toggleQuiet: () => void;
	} = $props();
	let box: HTMLElement;
	let input = $state<HTMLInputElement>();
	let query = $state('');
	let answer = $state('');
	let view = $state('ask');
	let searchTerm = $state('');
	let above = $state(false);
	let beside = $state(false);
	let wide = $state(false);
	const sizeLabel = $derived.by(() => {
		if (wide) return 'Restore answer size';
		return 'Expand answer';
	});
	const readingAnswer = $derived(view === 'ask' && !!answer);

	let actions = $state(false);
	const voice = createVoice(words => {
		sequence++;
		actions = false;
		query = words.slice(0, 160);
		if (words.length > 160) voice.state.notice = 'Only the first 160 characters fit. Review before sending.';
		onMood('Listening');
		input?.focus({ preventScroll: true });
	});
	const micLabel = $derived.by(() => {
		if (voice.state.listening) return 'Stop listening';
		if (voice.state.confirm) return 'Cancel voice input';
		return 'Dictate a question';
	});
	const speechLabel = $derived.by(() => {
		if (voice.state.speaking) return 'Stop reading';
		return 'Read answer aloud';
	});
	$effect(() => { if (quiet) voice.stop(); });
	function readAnswer() {
		const parts = [answer];
		if (summary) {
			const overview = box.querySelector('[data-summary-result]') ?? box.querySelector('[data-summary-preview]');
			if (overview?.textContent) parts.push(overview.textContent);
		} else if (sources?.links.length) {
			for (const link of box.querySelectorAll('.reference > a')) parts.push(link.textContent.replace('↗', ''));
		} else if (sources?.citations.length) {
			const passage = sources.citations.find(item => item.excerpt);
			if (passage && !sources.generated) {
				if (!answer.includes(passage.title)) parts.push(passage.title);
				parts.push(passage.excerpt);
			}
		} else parts.push(...results.map(result => result.title));
		voice.read(parts.join('. '));
	}
	let trail: HTMLDivElement;
	const home = !!document.querySelector('#profile-hero');

	let reaction: ReturnType<typeof setTimeout>;
	let readingSince = 0;
	function onMood(value: string) {
		clearTimeout(reaction);
		if (value === 'Reading') readingSince = performance.now();
		mood = value;
	}
	function reactToAnswer(found: boolean) {
		let delay = 0;
		if (mood === 'Reading') delay = Math.max(0, 1350 - (performance.now() - readingSince));
		clearTimeout(reaction);
		reaction = setTimeout(() => {
			if (!found) mood = 'Confused';
			else if (Math.random() < 0.5) mood = 'Excited';
			else mood = 'Proud';
			reaction = setTimeout(() => {
				if (found) mood = 'Playful';
				else mood = 'Curious';
				reaction = setTimeout(() => mood = 'Helpful', 380);
			}, 720);
		}, delay);
	}
	function acknowledge() {
		if (mood !== 'Helpful' && mood !== 'Listening') return;
		onMood('Curious');
		reaction = setTimeout(() => mood = 'Listening', 620);
	}
	function close() {
		dismiss();
		owl.focus({ preventScroll: true });
	}
	function change(next: string) {
		voice.stop();
		sequence++;
		clearTimeout(reaction);
		actions = false;
		view = next;
		box.scrollTop = 0;
		if (view === 'ask') {
			mood = 'Listening';
			void tick().then(() => input?.focus({ preventScroll: true }));
		}
	}
	function search() {
		close();
		openSearch(searchTerm);
	}
	let results = $state<Match[]>([]);
	let sources = $state.raw<Evidence>();
	let lastQuestion = $state('');
	let history = $state<{ question: string; reply: string }[]>([]);
	const conversational = $derived(semantic.enabled || localAnswers.enabled);
	let summary = $state(false);
	let sequence = 0;
	const headings = sections();
	const destinations = $derived(localDestinations(nav));

	function align() {
		const viewport = window.visualViewport;
		const top = viewport?.offsetTop ?? 0;
		const height = viewport?.height ?? innerHeight;
		const bottom = top + height;
		const width = viewport?.width ?? innerWidth;
		const start = viewport?.offsetLeft ?? 0;
		box.style.maxWidth = `${Math.max(0, width - 20)}px`;
		if (readingAnswer && wide) {
			const owlRect = owl.getBoundingClientRect();
			let room = height;
			let y = top;
			const x = start + (width - box.offsetWidth) / 2;
			// Leave the companion in view when there is room for both.
			if (owlRect.left < x + box.offsetWidth && owlRect.right > x) {
				if (owlRect.top - top > height * 0.7) room = owlRect.top - top;
				else if (bottom - owlRect.bottom > height * 0.7) {
					y = owlRect.bottom;
					room = bottom - y;
				}
			}
			box.style.maxHeight = `${Math.max(0, room - 24)}px`;
			box.style.left = `${x}px`;
			box.style.top = `${y + (room - box.offsetHeight) / 2}px`;
			return;
		}
		const rect = owl.getBoundingClientRect();
		const center = rect.left + rect.width / 2;
		beside = rect.left - start > box.offsetWidth + 34 && rect.top > top + 160 && bottom - rect.top > 70;
		let left = Math.max(start + 10, Math.min(start + width - box.offsetWidth - 10, center - box.offsetWidth / 2));
		if (beside) left = rect.left - box.offsetWidth - 18;
		box.style.left = `${left}px`;
		if (beside) {
			above = true;
			trail.style.left = `${rect.left - 12}px`;
			box.style.setProperty('--tip', '100%');
			box.style.maxHeight = `${Math.max(120, Math.min(height - 32, innerHeight * 0.68))}px`;
			const landing = Math.min(bottom - 14, rect.top + rect.height * 0.38 + box.offsetHeight / 2, rect.bottom + 14);
			trail.style.top = `${Math.min(rect.top + rect.height * 0.38, landing - 28)}px`;
			box.style.top = `${Math.max(top + 10, landing - box.offsetHeight)}px`;
			return;
		}
		above = rect.top - top > bottom - rect.bottom;
		if (home && bottom - rect.bottom >= 310) above = false;
		trail.style.left = `${center - 10}px`;
		if (above) trail.style.top = `${rect.top - 18}px`;
		else trail.style.top = `${rect.bottom - 3}px`;
		box.style.setProperty('--tip', `${Math.min(box.offsetWidth - 26, Math.max(26, center - left))}px`);
		let space = bottom - rect.bottom;
		if (above) space = Math.min(rect.top, bottom) - top;
		box.style.maxHeight = `${Math.max(120, Math.min(space - 38, innerHeight * 0.68))}px`;
		let y = rect.bottom + 26;
		if (above) y = Math.min(rect.top, bottom) - box.offsetHeight - 26;
		box.style.top = `${Math.max(top + 6, y)}px`;
	}
	$effect(() => {
		if (box) align();
	});
	onMount(() => {
		void restoreLevel();
		align();
		input?.focus({ preventScroll: true });
		const observer = new ResizeObserver(align);
		observer.observe(box);
		window.addEventListener('resize', align);
		window.visualViewport?.addEventListener('resize', align);
		window.visualViewport?.addEventListener('scroll', align);
		return () => {
			sequence++;
			voice.stop();
			clearTimeout(reaction);
			observer.disconnect();
			window.removeEventListener('resize', align);
			window.visualViewport?.removeEventListener('resize', align);
			window.visualViewport?.removeEventListener('scroll', align);
		};
	});
	function outside(event: PointerEvent) {
		if (!event.composedPath().includes(box) && !event.composedPath().includes(owl)) dismiss();
	}
	function jump(node: HTMLElement) {
		dismiss();
		reveal(node);
		guide(node);
	}
	function respond(message: string, found = true) {
		answer = message;
		reactToAnswer(found);
	}
	async function navigate(href?: string) {
		const path = href && publicPath(href);
		if (!path) {
			respond('I can’t open that item. Choose a visible result or a page link.', false);
			return;
		}
		try {
			await goto(path);
			dismiss();
		} catch (error) {
			console.warn('[Aksa] Navigation failed', error);
			respond('I couldn’t open that page.', false);
		}
	}

	let choices = $state<ReturnType<typeof sortChoices>>([]);
	let themeHelp = $state(false);
	function chooseTheme(mode: 'dark' | 'light') {
		setTheme(mode);
		themeHelp = false;
		respond(`The site is now in ${mode} mode.`);
	}

	function perform(action: ReturnType<typeof command>) {
		switch (action.type) {
			case 'reading':
				if (requestReadingMode(action.enabled)) close();
				else respond('Reading mode is available on blog articles, not on this page.', false);
				break;
			case 'filter':
			case 'filters':
			case 'sort': {
				const outcome = applyListing(action);
				choices = outcome.choices ?? [];
				respond(outcome.message, outcome.found);
				break;
			}
			case 'themeHelp':
				themeHelp = true;
				respond('Use the sun or moon button in the sidebar or mobile header. You can also say “switch to dark mode” or choose below.');
				break;
			case 'themeToggle':
				if (document.documentElement.dataset.theme === 'dark') chooseTheme('light');
				else chooseTheme('dark');
				break;
			case 'theme': chooseTheme(action.mode); break;
			case 'page': void navigate(action.href); break;
			case 'result': {
				const links = [...box.querySelectorAll<HTMLAnchorElement>('a[data-result]')].filter(node => node.getClientRects().length);
				const link = links[action.index];
				if (!link) respond('Choose one of the visible results.', false);
				else if (link.target === '_blank') link.click();
				else void navigate(link.getAttribute('href') ?? undefined);
				break;
			}
			case 'ambiguous':
				respond('Which section? ' + action.labels.join(' · '));
				break;
			case 'element': void navigate(contentLinks()[action.index]?.href); break;
			case 'heading': jump(action.node); break;
			case 'highlight':
				if (highlightText(action.query)) dismiss();
				else respond('I couldn’t find that text on this page.', false);
				break;
			case 'scroll':
				dismiss();
				scrollPage(action.direction, quiet || matchMedia('(prefers-reduced-motion: reduce)').matches);
				break;
			case 'summary':
				results = [];
				answer = 'Here’s a guide to this page.';
				summary = true;
				onMood('Reading');
				break;
			default: return false;
		}
		return true;
	}
	async function refineAnswer(text: string, data: Evidence, request: number) {
		try {
			const generated = await synthesize(text, data);
			if (!generated || request !== sequence || sources !== data) return;
			// Don't replace a passage someone has already started using.
			if (box.scrollTop > 0 || box.querySelector('.answer-sheet :focus') || voice.state.speaking) return;
			sources = { ...data, message: generated, generated: true };
			answer = generated;
		} catch (error) {
			console.warn('[Aksa] Keeping published excerpts', error);
		}
	}

	async function ask(question: string) {
		actions = false;
		const previous = sources;
		const text = withContext(question.trim(), previous);
		if (!text) return;
		voice.stop();
		const request = ++sequence;
		onMood('Listening');
		query = '';
		const action = command(text, destinations, headings);
		themeHelp = false;
		choices = [];
		box.scrollTop = 0;
		if (lastQuestion && previous && conversational) {
			let reply = answer;
			if (previous.citations.length > 1) reply += ' · ' + previous.citations.slice(0, 5).map(item => item.title).join(', ');
			else if (!previous.generated && previous.citations[0]?.excerpt) reply += ' · ' + previous.citations[0].excerpt;
			history = [...history.slice(-4), { question: lastQuestion, reply }];
		}
		lastQuestion = '';
		if (action.type !== 'result') {
			sources = undefined;
			results = [];
			summary = false;
			searchTerm = '';
		}
		if (perform(action)) return;
		if (/^(hi|hello|hey|halo|who are you|what can you do)\b/i.test(text)) {
			respond('Try “open page Atlas Nusantara”, “open first result”, “show filters”, “dark mode”, “enter reading mode”, or “summarize”.');
			return;
		}

		if (action.type !== 'search' && action.type !== 'open') return;
		if (!action.query) { search(); return; }
		let terms = action.query;
		if (action.type === 'search') terms = action.query.replace(/\b(can|could|you|please|where|how|what|who|tell|siapa|are|the|is|do|i|me|about|my|your|show|posts?|articles?|find|on)\b/gi, ' ').trim();
		if (!terms) { respond('What topic should I look for? Try “Java” or “testing”.'); return; }
		lastQuestion = question.trim();
		searchTerm = action.query;
		answer = 'Looking through the site…';
		onMood('Reading');
		try {
			const direct = await directAnswer(question, previous).catch(error => {
				console.warn('[Aksa] Published details unavailable; using search', error);
			});
			if (request !== sequence) return;
			if (direct) {
				if (/^(open|buka|go to)\s/i.test(question) && direct.citations.length === 1) {
					return navigate(direct.citations[0].href);
				}
				if (direct.citations.length) sources = direct;
				respond(direct.message, direct.citations.length > 0);
				return;
			}
			const hits = await rankedSearch(terms, undefined, text);
			if (request !== sequence) return;
			if (action.type === 'open') {
				const exact = hits.filter(hit => hit.title.toLowerCase() === terms.toLowerCase());
				if (exact.length === 1) return navigate(exact[0].href);
			}
			const data = await evidence(text, hits, destinations).catch(error => {
				console.warn('[Aksa] Source details unavailable', error);
			});
			if (request !== sequence) return;
			if (data && (data.citations.length || data.links.length)) {
				results = hits.slice(0, 3);
				sources = data;
				respond(data.message);
				void refineAnswer(text, data, request);
			} else {
				results = hits.slice(0, 3);
				if (results.length) respond(`Here’s what I found for “${terms}”.`);
				else respond('I couldn’t find that on this site. Try a shorter topic or “open portfolio”.', false);
			}
		} catch (error) {
			if (request !== sequence) return;
			console.warn('[Aksa] Search unavailable', error);
			respond('I couldn’t load the site index. Try again or ask me to open a page.', false);
		}
		await tick();
		if (request === sequence) box.scrollTop = 0;
	}
</script>
<svelte:window onpointerdown={outside} onkeydown={event => { if (event.key === 'Escape') close(); }} />
<div bind:this={trail} class="trail" hidden={readingAnswer && wide} class:above class:beside aria-hidden="true"></div>
{#snippet closeButton()}
	<button class="tool" aria-label="Close conversation" title="Close conversation" onclick={close}>
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg>
	</button>
{/snippet}
<section class="thought" class:wide={readingAnswer && wide} class:reading-answer={readingAnswer} class:above class:beside class:expanded={view !== 'ask' || actions || !!answer || voice.state.confirm || voice.state.listening || !!voice.state.notice} bind:this={box} aria-label="Ask Aksa" onfocusin={event => {
		if (event.target !== input) acknowledge();
	}} onchange={acknowledge}>
	{#if view !== 'ask'}
		<header>
			<button class="back" onclick={() => change('ask')}>← Back</button>
			<h2>Explore</h2>
			{@render closeButton()}
		</header>
	{/if}
	{#if view === 'ask'}
		<form onsubmit={event => {event.preventDefault(); void ask(query);}}>
			<input bind:this={input} bind:value={query} aria-label="Ask Aksa a question" placeholder="Ask me something…" maxlength="160" autocomplete="off" oninput={() => { voice.stop(); sequence++; actions = false; onMood('Listening'); }} />
			{#if voice.state.canDictate && !query.trim()}
				<button type="button" class:recording={voice.state.listening} aria-label={micLabel} title={micLabel} onclick={() => { actions = false; voice.listen(); }}>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						{#if voice.state.listening}<rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/>
						{:else}<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-3 0h6"/>{/if}
					</svg>
				</button>
			{/if}
			{#if query.trim()}
				<button class="send" type="submit" aria-label="Send question">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>
				</button>
			{:else}
				<button type="button" aria-label="More options" aria-expanded={actions} onclick={() => { voice.stop(); actions = !actions; }}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.1m6.9 0h.1m6.9 0h.1" stroke-width="3.5"/></svg>
				</button>
			{/if}
		</form>
		{#if voice.state.confirm}
			<p class="voice-note">Your browser may send audio to its speech service. Review the text before sending.</p>
			<div class="actions">
				<button onclick={voice.approve}>Start dictation</button>
				<button onclick={voice.stop}>Cancel</button>
			</div>
		{/if}
		<div role="status" class="voice-note">{#if voice.state.listening}Listening…{:else}{voice.state.notice}{/if}</div>
		{#if actions}
			<div class="actions">
				<button onclick={() => change('explore')}>Explore</button>
				<button onclick={() => ask('summary')}>Summarize</button>
				<button aria-pressed={sound} onclick={toggleSound} disabled={quiet}>Sound {#if sound}on{:else}off{/if}</button>
				<button aria-pressed={quiet} onclick={toggleQuiet}>Quiet mode</button>
			</div>
			<button class="smarter" aria-haspopup="dialog" onclick={smarter}>
				Smarter search ·
				{#if localAnswers.loading}Qwen3 {localAnswers.progress}%
				{:else if semantic.loading}{semantic.status}
				{:else if localAnswers.enabled && semantic.ready}Combined
				{:else if localAnswers.enabled}Local answers
				{:else if semantic.enabled}Related search
				{:else}Basic{/if}
			</button>
		{/if}
		{#if readingAnswer}
			<div class="adjust" role="group" aria-label="Reading controls">
				{#if voice.state.canRead && !quiet && answer !== 'Looking through the site…'}
					<button class="tool speech" aria-label={speechLabel} title={speechLabel} onclick={readAnswer}>
						<svg viewBox="0 0 24 24" aria-hidden="true">
							{#if voice.state.speaking}<rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/>
							{:else}<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>{/if}
						</svg>
					</button>
				{/if}
				<button class="tool" aria-label={sizeLabel} title={sizeLabel} onclick={() => wide = !wide}>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						{#if wide}<path d="M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6"/>
						{:else}<path d="M3 9V3h6m12 6V3h-6M3 15v6h6m12-6v6h-6"/>{/if}
					</svg>
				</button>
				{@render closeButton()}
			</div>
		{/if}
		{#if conversational && lastQuestion}
			{#if history.length}
				<details class="history">
					<summary>Earlier in this chat ({history.length})</summary>
					{#each history as turn}
						<p class="question">{turn.question}</p>
						<p>{turn.reply}</p>
					{/each}
				</details>
			{/if}
			<p class="question">{lastQuestion}</p>
		{/if}
		<div class="response" role="status">
			{#if sources?.generated}<small>Local AI · Check the sources</small><br />{/if}
			{answer}
		</div>
		{#if choices.length}
			<div class="actions" role="group" aria-label="Sort this page">
				{#each choices as choice}
					<button onclick={() => ask('sort by ' + choice.value)}>{choice.label}</button>
				{/each}
			</div>
		{/if}
		{#if themeHelp}
			<div class="actions">
				<button onclick={() => chooseTheme('light')}>Light mode</button>
				<button onclick={() => chooseTheme('dark')}>Dark mode</button>
			</div>
		{/if}
		{#snippet fallback()}
			{#each results as link, index (link.href)}
				<a data-result href={link.href}>{index + 1}. {link.title}</a>
			{:else}
				{#each sources?.citations ?? [] as item}
					<a data-result href={item.href}>{item.title}</a>
				{/each}
			{/each}
		{/snippet}
		{#if sources}
			{#key sources}
				<svelte:boundary>
					{#await import('./Answer.svelte') then module}
						<module.default data={sources} onFailure={() => {
							sources = undefined;
							answer = 'Related pages';
						}} />
					{:catch}
						{@render fallback()}
					{/await}
					{#snippet failed()}{@render fallback()}{/snippet}
				</svelte:boundary>
			{/key}
		{:else}
			{@render fallback()}
		{/if}
		{#if conversational && sources?.citations.length === 1 && (sources.citations[0].href === '/profile/' || sources.citations[0].href.startsWith('/portfolio/'))}
			{@const subject = sources.citations[0]}
			<div class="actions" role="group" aria-label="Follow-up questions">
				{#if subject.href === '/profile/'}
					<button onclick={() => ask('Show me the latest project')}>Latest project</button>
					<button onclick={() => ask('Show me the latest posts')}>Recent posts</button>
				{:else if subject.href.startsWith('/portfolio/')}
					<button onclick={() => ask('Tell me more')}>Tell me more</button>
					<button onclick={() => ask('What came before that?')}>Previous project</button>
				{/if}
			</div>
		{/if}
		{#if searchTerm}<button class="more" onclick={search}>Open site search →</button>{/if}
		{#if summary}<LocalSummary {headings} {jump} onMood={value => {
			if (value === 'Proud') reactToAnswer(true);
			else onMood(value);
		}} />{/if}
	{:else}
		{#if headings.length}
			<h3>On this page</h3>
			{#each headings as item}<button class="heading" onclick={() => jump(item.node)}>{item.label}</button>{/each}
		{/if}
		<h3>Elsewhere</h3>
		{#each destinations as item}<a href={item.href}>{item.label}</a>{/each}
	{/if}
</section>
<style>
	.thought {
		--surface: var(--hg-paper);
		--edge: color-mix(in srgb,var(--accent) 36%,var(--border-color));
		position:fixed;z-index:1202;width:min(350px,calc(100vw - 20px));box-sizing:border-box;
		overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;
		padding:10px 16px 6px;border:1px solid var(--edge);border-radius:20px;
		color:var(--text-primary);font:inherit;font-size:14px;line-height:1.5;overflow-wrap:anywhere;
		background:linear-gradient(115deg,var(--accent-subtle),transparent 64%),var(--surface);
		box-shadow:0 12px 36px #120e0b30,inset 0 1px 0 #ffffff14;
		transform-origin:var(--tip) top;
	}
	.thought:not(.expanded) {
		border-radius:17px; padding:6px; width:min(320px,calc(100vw - 20px));
		background:linear-gradient(118deg,var(--accent-subtle),transparent 85%),color-mix(in oklab,var(--accent) 9%,var(--hg-paper));
	}
	.thought:focus-within {border-color:var(--hg-accent-text);box-shadow:0 0 0 2px var(--accent-subtle),var(--card-shadow)}
	.thought:not(.expanded) input {padding-left:12px;font-size:16px}
	.thought:not(.expanded) input::placeholder {color:inherit;opacity:.88}
	.thought:not(.expanded) form button {color:inherit;border-radius:12px}
	.thought:not(.expanded) form button:is(:hover,:focus-visible),.thought:not(.expanded) .send {background:#0001;outline-color:currentColor}
	.trail{pointer-events:none;position:fixed;z-index:1202;width:24px;height:22px}
	.trail::before,.trail::after{content:'';position:absolute;border-radius:50%;background:color-mix(in oklab,var(--accent) 26%,var(--hg-paper));border:1px solid var(--hg-rule);box-shadow:0 2px 5px #15100e25}
	.trail::before{width:14px;height:13px;bottom:0;left:0}
	.trail::after{width:7px;height:7px;top:0;right:0}
	.trail.above{transform:scaleY(-1)}
	.trail.beside{transform:rotate(58deg)}
	.thought.above{transform-origin:var(--tip) bottom}
	.thought.beside{transform-origin:right center}
	header,form,.actions{display:flex;align-items:center}
	header{gap:6px;margin-bottom:6px}
	h2{flex:1;font:600 23px/1.12 'Raksara Cormorant',Georgia,serif;margin:0}
	h3{font-weight:600;margin:12px 0 3px}
	.thought :global(button),a{display:inline-flex;align-items:center;justify-content:center;color:inherit;font:inherit;min-height:44px;border:none;border-radius:10px;background:none;padding:0 8px;cursor:pointer}
	.thought :global(button:not(:disabled):hover),a:hover{background:var(--accent-subtle);color:var(--accent-hover)}
	.thought :global(button:active){transform:scale(.97)}
	.thought :global(button:disabled){cursor:default;opacity:.52}
	.thought :global(:focus-visible){outline:2px solid var(--accent-hover);outline-offset:-2px}
	.thought .tool{width:46px;height:46px;flex:none;padding:0;border:1px solid var(--hg-rule);border-radius:14px;color:var(--text-primary);background:var(--accent-subtle)}
	.tool svg{width:21px;height:21px;stroke-width:1.9}
	svg{width:19px;height:19px;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;fill:none}
	form{gap:6px}
	input{flex:1;min-width:0;height:44px;padding:0 4px;color:inherit;font:inherit;font-size:17px;background:none;border:0}
	input::placeholder{color:var(--text-secondary);opacity:1}
	.thought input:focus-visible{outline:none}
	.thought form button{width:44px;color:var(--hg-accent-text);border-radius:50%}
	.thought .send,.thought .recording{background:var(--accent-subtle)}
	.thought .speech{margin-right:auto}
	.voice-note:not(:empty){margin:8px 0;line-height:1.55;font-size:1rem}
	.thought form button{flex-shrink:0}
	.smarter{width:100%;min-height:44px}
	.actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:8px 0;border-top:1px solid var(--border-color)}
	.thought.reading-answer{width:430px;font-size:1rem;line-height:1.6;scroll-padding-top:60px}
	.thought.wide{width:740px;font-size:1.125rem;padding-inline:clamp(14px,4vw,32px);height:92dvh}
	.adjust{position:sticky;top:-10px;z-index:2;display:flex;justify-content:flex-end;align-items:center;gap:8px;background:var(--surface);border-bottom:1px solid var(--hg-rule);padding-block:6px;margin-bottom:10px}
	.question{margin:6px 0 10px auto;width:fit-content;max-width:90%;padding:6px 12px;border-radius:14px 14px 4px 14px;background:var(--accent-subtle)}
	.history{color:var(--text-secondary);font-size:.88em}
	.history summary{cursor:pointer;padding-block:10px}
	.history p{white-space:pre-line}
	.response:not(:empty){margin:6px 0 10px}
	.thought.reading-answer a{flex-wrap:wrap;column-gap:8px}
	@media(max-height:420px){.adjust{position:static}}
	.thought a,.thought .heading,.thought .more{display:flex;justify-content:flex-start;text-align:left;width:100%;padding:8px 4px;border-top:1px solid var(--border-color);border-radius:0}
	.thought .more,.thought .back{color:var(--accent-hover)}
	.thought .back{margin-left:-8px}
	@media(prefers-reduced-motion:no-preference){
		.thought{animation:arrive 165ms cubic-bezier(.23,1,.32,1)}
		.thought :global(button){transition:transform 120ms ease-out,background-color 120ms ease-out}
	}
	@keyframes arrive {from{opacity:0;transform:scale(.97)}}
	@media print{.thought,.trail{display:none}}
</style>

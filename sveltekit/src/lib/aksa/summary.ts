export const modelId = 'Xenova/distilbart-cnn-6-6';
export const revision = '6b476295a3cf27d5b20e8c8b847a54ab8e5d0df9';
export { summaryCache as modelCache } from './model-storage';

/** Only extract published, visible prose; never read user input, comments or the guide itself. */
export function articleText() {
	const paragraphs = document.querySelectorAll<HTMLElement>('#content .article-body p');
	return Array.from(paragraphs)
		.filter(p => p.getClientRects().length && !p.closest('form, dialog, [contenteditable], [hidden], [aria-hidden=true], .comments, .giscus'))
		.map(p => p.innerText.trim())
		.filter(Boolean)
		.join('\n');
}

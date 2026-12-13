import { assetUrl } from './utils';

const svgCache = new Map<string, Promise<string>>();

/**
 * Fetch and cache an inline SVG logo so layout chrome and footers share
 * a single network request per session.
 */
export function fetchLogoSvg(source: string): Promise<string> {
	const url = assetUrl(source);
	const cached = svgCache.get(url);
	if (cached) return cached;

	const request = fetch(url).then((response) => {
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return response.text();
	});
	svgCache.set(url, request);
	request.catch(() => {
		if (svgCache.get(url) === request) svgCache.delete(url);
	});
	return request;
}

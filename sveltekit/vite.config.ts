import config from './kit-config.js';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [tailwindcss(), sveltekit(config)],
	envPrefix: ['VITE_', 'PUBLIC_TURNSTILE_SITE_KEY'],
	// SQLite resolves its sibling WASM file relative to import.meta.url.
	optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
	worker: { format: 'es' },
	define: {
		// Injected at build time — used by metadata.ts to bust browser HTTP cache
		// for metadata JSON files after each new deployment.
		__BUILD_TS__: JSON.stringify(Date.now().toString(36)),
	},
});

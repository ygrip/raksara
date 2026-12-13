import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type { SearchDocument } from './search';

async function buildIndex(documents: SearchDocument[]) {
	const sqlite = await sqlite3InitModule();
	const db = new sqlite.oo1.DB(':memory:');
	db.exec('CREATE VIRTUAL TABLE pages USING fts5(title, tags, category, body)');
	db.transaction(() => {
		const insert = db.prepare('INSERT INTO pages VALUES (?, ?, ?, ?)');
		try {
			for (const doc of documents) {
				insert.bind([doc.title, doc.tags ?? '', doc.category ?? '', doc.body ?? '']).stepReset();
			}
		} finally { insert.finalize(); }
	});
	return db;
}

let database: ReturnType<typeof buildIndex>;
async function search({ id, terms, documents }: { id: number; terms: string[]; documents?: SearchDocument[] }) {
	if (documents) database = buildIndex(documents);
	const db = await database;
	if (!terms.length) {
		self.postMessage({ id, rows: [] });
		return;
	}
	// Only quoted literal prefixes enter the MATCH grammar, never raw user syntax.
	const expression = terms.map(term => `"${term.replaceAll('"', '""')}"*`).join(' OR ');
	const rows = db.selectValues('SELECT rowid - 1 FROM pages WHERE pages MATCH ? ORDER BY bm25(pages, 6, 3, 2, 1), rowid LIMIT 50', [expression]);
	self.postMessage({ id, rows });
}
self.onmessage = event => {
	void search(event.data).catch(error => self.postMessage({ error: String(error) }));
};

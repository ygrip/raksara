// The external tensor file is pinned by answerRevision. Store complete blocks in
// the same cache as the graph so deletion and quota accounting stay atomic.
export const weightBytes = 403_007_488;
const blockSize = 4 * 1024 * 1024;

export function blockKey(url: string, offset: number) {
	return `${url}?aksa-offset=${offset}`;
}

export function savedBytes(url: string, files: Map<string, number>, total = weightBytes) {
	let offset = 0;
	while (offset < total) {
		const length = Math.min(blockSize, total - offset);
		if (files.get(blockKey(url, offset)) !== length) break;
		offset += length;
	}
	return offset;
}

async function openStream(url: string, offset: number, total: number, signal: AbortSignal) {
	const headers = new Headers();
	if (offset) headers.set('Range', `bytes=${offset}-`);
	const response = await fetch(url, { headers, signal });
	if (!response.ok || !response.body) throw new Error(`Weight transfer failed: ${response.status}`);
	const range = response.headers.get('content-range');
	const length = Number(response.headers.get('content-length'));
	if (response.status === 206) {
		if (range && range !== `bytes ${offset}-${total - 1}/${total}`) throw new Error('Invalid checkpoint range');
		if (length !== total - offset && !range) throw new Error('Cannot verify checkpoint range');
	} else if (response.status !== 200 || (length && length !== total)) {
		throw new Error('Unexpected weight file size');
	}
	const reader = response.body.getReader();
	// Some CDNs ignore Range. Never append a full response to a saved prefix.
	let skip = 0;
	if (response.status === 200) skip = offset;
	let buffer: Uint8Array = new Uint8Array(0);
	return async (size: number) => {
		const block = new Uint8Array(size);
		let written = 0;
		while (written < size) {
			if (!buffer.length) {
				const next = await reader.read();
				if (next.done) throw new Error('Weight transfer interrupted');
				buffer = next.value;
			}
			if (skip) {
				const discard = Math.min(skip, buffer.length);
				buffer = buffer.subarray(discard);
				skip -= discard;
				continue;
			}
			const count = Math.min(size - written, buffer.length);
			block.set(buffer.subarray(0, count), written);
			buffer = buffer.subarray(count);
			written += count;
		}
		return block;
	};
}

export function weightResponse(url: string, saved: number, cache: Cache,
	put: (key: string, response: Response) => Promise<void>, total = weightBytes) {
	let offset = 0;
	let read: Awaited<ReturnType<typeof openStream>> | undefined;
	async function nextBlock(length: number) {
		// A suspended browser may invalidate its connection. Retry from the
		// last persisted block, never from the middle of a partially read one.
		try {
			read ??= await openStream(url, offset, total, controller.signal);
			return await read(length);
		} catch (error) {
			if (controller.signal.aborted || !(error instanceof TypeError)) throw error;
			await new Promise(resolve => setTimeout(resolve, 1500));
			read = await openStream(url, offset, total, controller.signal);
			return read(length);
		}
	}
	const controller = new AbortController();
	const body = new ReadableStream<Uint8Array>({
		async pull(stream) {
			const key = blockKey(url, offset);
			const length = Math.min(blockSize, total - offset);
			let block: Uint8Array;
			if (offset < saved) {
				const response = await cache.match(key);
				if (!response) throw new Error('Checkpoint missing');
				block = new Uint8Array(await response.arrayBuffer());
				if (block.length !== length) throw new Error('Invalid checkpoint size');
			} else {
				const bytes = await nextBlock(length);
				try {
					await put(key, new Response(bytes, { headers: { 'content-length': String(length) } }));
				} catch (error) {
					controller.abort();
					throw error;
				}
				block = bytes;
			}
			stream.enqueue(block);
			offset += length;
			if (offset === total) {
				controller.abort();
				stream.close();
			}
		},
		cancel() { controller.abort(); }
	});
	return new Response(body, { headers: { 'content-length': String(total), 'content-type': 'application/octet-stream' } });
}

import { env, pipeline } from '@huggingface/transformers';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url';
import factory from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs?url';
import { modelCache, modelId, revision } from './summary';

// Construct this worker only after explicit consent. Do not use the library's CDN fallback.
env.allowLocalModels = false;
env.useBrowserCache = false;
if (!env.backends.onnx.wasm) throw new Error('WebAssembly runtime unavailable');
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = {
	wasm: new URL(wasm, self.location.href).href,
	mjs: new URL(factory, self.location.href).href
};
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

async function summarize(text: string) {
	env.customCache = await caches.open(modelCache);
	env.useCustomCache = true;
	const loaded = new Map<string, number>();
	const model = await pipeline('summarization', modelId, {
		revision,
		device: 'wasm',
		dtype: 'q8',
		progress_callback(event) {
			if (event.status !== 'progress') return;
			loaded.set(event.file, event.loaded);
			const bytes = Array.from(loaded.values()).reduce((sum, n) => sum + n, 0);
			self.postMessage({ kind: 'progress', bytes });
		}
	});
	self.postMessage({ kind: 'running' });
	try {
		// The tokenizer truncates at the model's context window. The pipeline accepts generation overrides.
		const options = { max_new_tokens: 96, min_length: 10, num_beams: 1, do_sample: false };
		const output = await model(text, options as Parameters<typeof model>[1]);
		const result = output.flat()[0]?.summary_text;
		if (!result) throw new Error('The model produced no summary');
		self.postMessage({ kind: 'result', result });
	} finally {
		await model.dispose();
	}
}

self.onmessage = (event: MessageEvent<string>) => {
	summarize(event.data).catch(error => {
		console.error('[Aksa] Local summarization failed', error);
		self.postMessage({ kind: 'failed' });
	});
};

import { pipeline } from '@huggingface/transformers';
import { ModelStorageError } from './model-storage';
import { loadModel } from './onnx';
import { modelCache, modelId, revision } from './summary';

async function summarize(text: string) {
	const loaded = new Map<string, number>();
	const model = await loadModel(modelCache, revision, 320_000_000, () => pipeline('summarization', modelId, {
		revision,
		device: 'wasm',
		dtype: 'q8',
		progress_callback(event) {
			if (event.status !== 'progress') return;
			loaded.set(event.file, event.loaded);
			const bytes = Array.from(loaded.values()).reduce((sum, n) => sum + n, 0);
			self.postMessage({ kind: 'progress', bytes });
		}
	}));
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
		let reason = '';
		if (error instanceof ModelStorageError) reason = error.message;
		self.postMessage({ kind: 'failed', reason });
	});
};

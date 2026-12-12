import { modelFiles, runtimeBytes, withStorageLock } from './model-storage';
import { env } from '@huggingface/transformers';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url';
import factory from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs?url';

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

export function loadModel<T>(name: string, revision: string, limit: number, load: () => Promise<T>, cachedOnly = false) {
	return withStorageLock(async () => {
		const files = await modelFiles(name, revision, limit);
		// Transformers v4 probes config and progress metadata before passing
		// pipeline options through. Pin those probes to the same cache keys
		// as the weights. Each model has its own dedicated worker.
		if (cachedOnly && !files.complete) throw new Error('Cached model is incomplete');
		env.remotePathTemplate = `{model}/resolve/${revision}/`;
		env.customCache = files.cache;
		env.useCustomCache = true;
		// A completed install can still probe for optional absent configs.
		// Return a local miss rather than making any model network requests.
		if (files.complete) env.fetch = async () => new Response(null, { status: 404 });
		if (!env.backends.onnx.wasm) throw new Error('WebAssembly runtime unavailable');
		env.backends.onnx.wasm.wasmBinary = await runtimeBytes(new URL(wasm, self.location.href).href);
		const model = await load();
		await files.finish();
		return model;
	});
}

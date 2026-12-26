import type { InferenceSession } from 'onnxruntime-web/webgpu';

const STALL_MS = 20_000;

/** 取得と読み込みは一度だけ行う。失敗したら次に使うときにやり直す */
export function lazy<T>(load: () => Promise<T>): () => Promise<T> {
	let current: Promise<T> | null = null;
	return () => {
		current ??= load().catch((error: unknown) => {
			current = null;
			throw error;
		});
		return current;
	};
}

/**
 * lazy に、待つ長さの上限を付ける。過ぎたら失敗とするが、取得は裏で続け、終わった後は使える。
 * 長さは取得を始めたときから数えるため、続けて頼んでも待ち時間は重ならない。
 */
export function patient<T>(load: () => Promise<T>, waitMs: number): () => Promise<T> {
	let deadline: Promise<never>;
	const get = lazy(() => {
		deadline = new Promise((_, reject) => {
			setTimeout(() => reject(new Error('時間内に準備できません')), waitMs);
		});
		deadline.catch(() => {});
		return load();
	});
	return () => {
		const result = get();
		return Promise.race([result, deadline]);
	};
}

/** 途中で届かなくなったら、次にやり直せるよう失敗にする */
async function download(url: string): Promise<Uint8Array<ArrayBuffer>> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const watch = () => {
		clearTimeout(timer);
		timer = setTimeout(() => controller.abort(), STALL_MS);
	};
	watch();
	try {
		const response = await fetch(url, { signal: controller.signal });
		if (!response.ok || !response.body) {
			throw new Error(`モデルを取得できません（${response.status}）`);
		}
		const received = response.body.pipeThrough(
			new TransformStream<Uint8Array, Uint8Array<ArrayBuffer>>({
				transform(chunk, stream) {
					watch();
					stream.enqueue(new Uint8Array(chunk));
				},
			}),
		);
		return new Uint8Array(await new Response(received).arrayBuffer());
	} finally {
		clearTimeout(timer);
	}
}

const loadRuntime = lazy(async () => {
	const [ort, { default: wasm }] = await Promise.all([
		import('onnxruntime-web/webgpu'),
		import('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'),
	]);
	// 外部の CDN ではなく、このアプリから配信する
	ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href };
	// 複数スレッドには、配信側で cross-origin isolation の設定が必要になる
	ort.env.wasm.numThreads = 1;
	return ort;
});

export interface Model {
	/** 1 枚の画像（1×3×H×W）を渡し、最初の出力を受け取る */
	run(data: Float32Array, height: number, width: number): Promise<Float32Array>;
}

/** WebGPU を先に試し、使えなければ WebAssembly で動かす */
export async function loadModel(url: string, output?: string): Promise<Model> {
	let bytes = await download(url);
	if (output) bytes = exposeOutput(bytes, output);
	const ort = await loadRuntime();
	const open = (provider: 'webgpu' | 'wasm'): Promise<InferenceSession> =>
		ort.InferenceSession.create(bytes, { executionProviders: [provider] });
	const runOn = async (session: InferenceSession, input: InstanceType<typeof ort.Tensor>) => {
		const name = output ?? session.outputNames[0];
		const result = await session.run({ [session.inputNames[0]]: input }, [name]);
		return Float32Array.from((await result[name].getData()) as Float32Array);
	};

	const gpu = 'gpu' in navigator ? await open('webgpu').catch(() => null) : null;
	let fallback = gpu === null;
	let session = gpu ?? (await open('wasm'));
	return {
		async run(data, height, width) {
			const input = new ort.Tensor('float32', data, [1, 3, height, width]);
			try {
				return await runOn(session, input);
			} catch (error) {
				if (fallback) throw error;
				// 読み込めても、対応していない計算で止まる GPU がある
				fallback = true;
				session = await open('wasm');
				return runOn(session, input);
			}
		},
	};
}

/**
 * モデルの途中の値を出力に加える。
 * ONNX は protobuf なので、graph.output だけを持つ ModelProto を末尾につなぐと結合される。
 */
export function exposeOutput(model: Uint8Array, name: string): Uint8Array<ArrayBuffer> {
	const text = new TextEncoder().encode(name);
	// float の型だけを書き、形は省く
	const type = [0x12, 0x04, 0x0a, 0x02, 0x08, 0x01];
	const value = [0x0a, text.length, ...text, ...type];
	const graph = [0x62, value.length, ...value];
	const added = [0x3a, graph.length, ...graph];
	const joined = new Uint8Array(model.length + added.length);
	joined.set(model);
	joined.set(added, model.length);
	return joined;
}

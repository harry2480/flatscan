import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

/** 文字の読み取りに使う言語データを、外部の CDN ではなくこのアプリから配信する */
function ocrLanguageData(): Plugin {
	const { resolve } = createRequire(import.meta.url);
	const files = new Map(
		['jpn', 'jpn_vert', 'eng'].map((code) => [
			`ocr/4.0.0_best_int/${code}.traineddata.gz`,
			resolve(`@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`),
		]),
	);
	return {
		name: 'ocr-language-data',
		configureServer(server) {
			server.middlewares.use((request, response, next) => {
				const path = files.get(request.url?.slice(1) ?? '');
				if (path) createReadStream(path).pipe(response);
				else next();
			});
		},
		async generateBundle() {
			for (const [fileName, path] of files) {
				this.emitFile({ type: 'asset', fileName, source: await readFile(path) });
			}
		},
	};
}

export default defineConfig({
	plugins: [
		react(),
		tailwindcss(),
		ocrLanguageData(),
		VitePWA({
			// 編集中に勝手に再読み込みしないよう、更新は次にアプリを開いたときに反映する
			registerType: 'prompt',
			includeAssets: ['icon.svg', 'apple-touch-icon.png'],
			workbox: {
				globPatterns: ['**/*.{js,css,html,svg,png}', 'assets/finger*.onnx'],
				// 画像処理の Worker（約 13MB）と指を探すモデルも、オフラインで使えるように最初に保存する
				maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
				globIgnores: ['**/tesseract*'],
				runtimeCaching: [
					{
						// 文字の読み取りと AI に使うファイルは大きいため、初めて使うときに保存する
						urlPattern: ({ sameOrigin, url }) =>
							sameOrigin && /tesseract|\.traineddata|ort-wasm|^\/models\//.test(url.pathname),
						handler: 'CacheFirst',
						options: { cacheName: 'ocr-assets' },
					},
				],
			},
			manifest: {
				name: 'FlatScan Web',
				short_name: 'FlatScan',
				description: '書籍・書類をブラウザで電子化する個人用ドキュメントスキャナー',
				lang: 'ja',
				display: 'standalone',
				background_color: '#f2f2f7',
				theme_color: '#f2f2f7',
				icons: [
					{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
					{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
				],
			},
		}),
	],
	resolve: {
		alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
	},
	test: {
		environment: 'jsdom',
		include: ['src/**/*.test.{ts,tsx}'],
		setupFiles: ['./test/setup.ts'],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'lcov'],
			include: ['src/**/*.{ts,tsx}'],
			exclude: ['src/**/*.test.{ts,tsx}', 'src/main.tsx', 'src/components/ui/**'],
		},
	},
});

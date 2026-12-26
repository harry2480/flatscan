import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		react(),
		tailwindcss(),
		VitePWA({
			// 編集中に勝手に再読み込みしないよう、更新は次にアプリを開いたときに反映する
			registerType: 'prompt',
			includeAssets: ['icon.svg', 'apple-touch-icon.png'],
			workbox: {
				globPatterns: ['**/*.{js,css,html,svg,png}'],
				// 画像処理の Worker（約 13MB）も、オフラインで使えるように最初に保存する
				maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
			},
			manifest: {
				name: 'FlatScan Web',
				short_name: 'FlatScan',
				description: '書籍・書類をブラウザで電子化する個人用ドキュメントスキャナー',
				lang: 'ja',
				display: 'standalone',
				background_color: '#f7f8f9',
				theme_color: '#f7f8f9',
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

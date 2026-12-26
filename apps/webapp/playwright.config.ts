import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	use: {
		baseURL: 'http://localhost:4173',
		// 実物の代わりに、Chromium が用意する映像をカメラとして使う
		launchOptions: {
			args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
		},
	},
	projects: [
		{ name: 'pc-chrome', use: { ...devices['Desktop Chrome'] } },
		{ name: 'android-chrome', use: { ...devices['Pixel 7'] } },
	],
	// 事前に pnpm build が必要。本番と同じ成果物で Service Worker も検証する
	webServer: {
		command: 'pnpm preview --port 4173 --strictPort',
		url: 'http://localhost:4173',
		reuseExistingServer: !process.env.CI,
	},
});

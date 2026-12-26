import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { reactRefresh } from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
	{
		ignores: [
			'**/dist',
			'**/dev-dist',
			'**/coverage',
			'**/playwright-report',
			'**/test-results',
			'**/.venv',
		],
	},
	js.configs.recommended,
	tseslint.configs.recommended,
	{
		files: ['apps/webapp/src/**/*.{ts,tsx}'],
		extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite()],
		languageOptions: { globals: globals.browser },
	},
	{
		// shadcn/ui の生成コードは variants などをコンポーネントと一緒に export する
		files: ['apps/webapp/src/components/ui/**'],
		rules: { 'react-refresh/only-export-components': 'off' },
	},
	{
		files: ['scripts/**/*.mjs'],
		languageOptions: { globals: globals.node },
	},
	{
		files: ['**/*.cjs'],
		languageOptions: { globals: globals.node, sourceType: 'commonjs' },
	},
	prettier,
);

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
	forbidden: [
		{
			name: 'no-circular',
			severity: 'error',
			comment: '循環依存は禁止',
			from: {},
			to: { circular: true },
		},
		{
			name: 'processing-no-depend-on-ui',
			severity: 'error',
			comment: '画像処理・AI・出力・保存は、画面と UI 状態に依存してはならない（NFR-040）',
			from: { path: '^src/(imaging|ai|export|storage)/' },
			to: { path: '^src/(components|stores|App)' },
		},
		{
			name: 'imaging-no-depend-on-storage',
			severity: 'error',
			comment: '画像処理は保存方式に依存してはならない（NFR-041）',
			from: { path: '^src/(imaging|ai)/' },
			to: { path: '^src/(storage|export)/' },
		},
	],
	options: {
		doNotFollow: { path: ['node_modules'] },
		tsPreCompilationDeps: true,
		tsConfig: { fileName: './tsconfig.json' },
		enhancedResolveOptions: {
			exportsFields: ['exports'],
			conditionNames: ['import', 'require', 'node', 'default'],
		},
	},
};

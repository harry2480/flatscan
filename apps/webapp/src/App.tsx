import { ScanLine } from 'lucide-react';

export function App() {
	return (
		<div className="flex min-h-dvh flex-col">
			<header className="border-b bg-card px-4 py-3 md:px-8">
				<h1 className="flex items-center gap-2 text-lg font-bold">
					<ScanLine className="size-5 text-primary" aria-hidden="true" />
					FlatScan Web
				</h1>
			</header>
			<main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 md:px-8">
				<h2 className="text-base font-semibold">プロジェクト</h2>
				<p className="mt-2 text-sm text-muted-foreground">スキャン機能は準備中です。</p>
			</main>
		</div>
	);
}

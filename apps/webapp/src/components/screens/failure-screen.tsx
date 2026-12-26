import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { type FailureKind, hrefTo, navigate } from '@/lib/router';
import { db } from '@/storage/db';
import { applyCrop } from '@/stores/crop';
import { useServerTask } from '@/components/parts/use-server-task';
import { applyEdit } from '@/stores/processing';
import { useSaveFailure } from '@/stores/save-failure';
import { curveEdit } from '@/stores/curve';
import { flattenOnServer } from '@/stores/server-tasks';

interface FailureLayoutProps {
	title: string;
	description: string;
	assurance: string;
	back?: ReactNode;
	children: ReactNode;
}

/** 問題の内容と、残っているデータと、次にできることを伝える共通の画面 */
export function FailureLayout({
	title,
	description,
	assurance,
	back,
	children,
}: FailureLayoutProps) {
	return (
		<main className="mx-auto flex h-full w-full max-w-[640px] flex-col">
			<div className="flex min-h-[62px] flex-none items-center px-5">{back}</div>
			<div className="flex flex-1 flex-col justify-center gap-3.5 px-7">
				<h1 className="text-[22px] leading-normal font-bold">{title}</h1>
				<p className="text-[15px] leading-[1.7] text-muted-foreground">{description}</p>
				<p className="text-sm leading-[1.7] font-bold">{assurance}</p>
			</div>
			<div className="flex flex-none flex-col gap-2 px-5 pt-3 pb-7">{children}</div>
		</main>
	);
}

export function LinkButton({
	href,
	primary = false,
	children,
}: {
	href: string;
	primary?: boolean;
	children: ReactNode;
}) {
	return (
		<Button asChild size="lg" variant={primary ? 'default' : 'outline'}>
			<a href={href}>{children}</a>
		</Button>
	);
}

const TEXTS: Record<FailureKind, { title: string; description: string; assurance: string }> = {
	detect: {
		title: 'ページの枠を見つけられませんでした',
		description: '背景と紙の色が近いと起きます。四隅を手で合わせてください。',
		assurance: '撮った写真は残っています。',
	},
	split: {
		title: '左右のページを分けられませんでした',
		description: '分ける位置を手で決めてください。',
		assurance: '撮った写真は残っています。',
	},
	curve: {
		title: 'ゆがみを直せませんでした',
		description: 'もう一度試すか、四隅を合わせて直してください。',
		assurance: '元の画像は変わっていません。',
	},
	model: {
		title: '画像を直すAIを読み込めませんでした',
		description: '通信の状態を確かめて、やり直してください。AIを使わない簡単な補正もできます。',
		assurance: '本のデータは残っています。',
	},
	offline: {
		title: '通信が切れたため、サーバーの処理を止めました',
		description: '端末の中で処理するように切り替えられます。',
		assurance: '元の画像は残っています。',
	},
	timeout: {
		title: 'サーバーから時間内に返事がありませんでした',
		description: 'やり直すと、画像をもう一度送ります。',
		assurance: '元の画像は残っています。',
	},
	server: {
		title: 'サーバーで処理できませんでした',
		description: 'サーバーに送った一時データは削除を行います。',
		assurance: '元の画像は残っています。',
	},
	denied: {
		title: 'サーバーのアクセスキーが違います',
		description: '設定で、アクセスキーを確かめてください。',
		assurance: '元の画像は残っています。',
	},
	disabled: {
		title: 'サーバーを使わない設定になっています',
		description: '画像は送っていません。端末の中で処理するか、設定を変えてください。',
		assurance: '元の画像は残っています。',
	},
};

interface FailureScreenProps {
	kind: FailureKind;
	bookId?: string;
	pageId?: string;
}

export function FailureScreen({ kind, bookId, pageId }: FailureScreenProps) {
	const at = bookId && pageId ? { bookId, pageId } : null;
	const pageHref = at ? hrefTo.page(at.bookId, at.pageId) : hrefTo.home();
	const toolHref = (view: 'crop' | 'tone') =>
		at ? hrefTo.page(at.bookId, at.pageId, view) : hrefTo.home();
	const bookHref = bookId ? hrefTo.book(bookId) : hrefTo.home();

	const treatAsSinglePage = async () => {
		const page = pageId ? await db.pages.get(pageId) : undefined;
		if (page?.cropParameters) await applyCrop(page, page.cropParameters.corners, null);
		navigate(pageHref, { replace: true });
	};
	const retry = async () => {
		if (pageId) await applyEdit([pageId], (page) => curveEdit(page, {}));
		navigate(pageHref, { replace: true });
	};
	const processLocally = async () => {
		if (pageId) {
			await applyEdit([pageId], (page) => ({
				...curveEdit(page, { autoCurve: 100 }),
				curveGrid: null,
			}));
		}
		navigate(pageHref, { replace: true });
	};
	const task = useServerTask();
	const sendAgain = () =>
		void task.run(
			async (signal) => {
				const page = pageId ? await db.pages.get(pageId) : undefined;
				if (page) await flattenOnServer(page, signal);
				navigate(pageHref, { replace: true });
			},
			(reason) => at && navigate(hrefTo.failure(reason, at), { replace: true }),
		);
	const action = (label: string, run: () => void, primary = true) => (
		<Button size="lg" variant={primary ? 'default' : 'outline'} onClick={run}>
			{label}
		</Button>
	);

	const localOrSettings = (
		<>
			{action('端末の中で処理する', () => void processLocally(), false)}
			<LinkButton href={hrefTo.plain('settings')} primary>
				設定を開く
			</LinkButton>
		</>
	);

	const actions: Record<FailureKind, ReactNode> = {
		detect: (
			<>
				<LinkButton href={hrefTo.capture({ bookId, replace: pageId })}>撮り直す</LinkButton>
				<LinkButton href={toolHref('crop')} primary>
					四隅を合わせる
				</LinkButton>
			</>
		),
		split: (
			<>
				{action('1ページとして使う', () => void treatAsSinglePage(), false)}
				<LinkButton href={toolHref('crop')} primary>
					分割位置を決める
				</LinkButton>
			</>
		),
		curve: (
			<>
				<LinkButton href={toolHref('crop')}>手で直す</LinkButton>
				{action('もう一度試す', () => void retry())}
			</>
		),
		model: (
			<>
				<LinkButton href={toolHref('tone')}>簡単な補正を使う</LinkButton>
				{action('もう一度読み込む', () => void retry())}
			</>
		),
		offline: (
			<>
				<LinkButton href={bookHref}>あとでやり直す</LinkButton>
				{action('端末の中で処理する', () => void processLocally())}
			</>
		),
		timeout: (
			<>
				<LinkButton href={bookHref}>中止する</LinkButton>
				{action('端末の中で処理する', () => void processLocally(), false)}
				{task.running ? action('送信を止める', task.stop) : action('もう一度送る', sendAgain)}
			</>
		),
		server: (
			<>
				<LinkButton href={pageHref}>戻る</LinkButton>
				{action('端末の中で処理する', () => void processLocally())}
			</>
		),
		denied: localOrSettings,
		disabled: localOrSettings,
	};

	return (
		<FailureLayout
			{...TEXTS[kind]}
			back={
				<Button asChild variant="ghost" className="px-0">
					<a href={pageHref}>‹ 戻る</a>
				</Button>
			}
		>
			{actions[kind]}
		</FailureLayout>
	);
}

/** 保存の失敗。入力中の画面を残したまま上に重ねる */
export function SaveFailureOverlay() {
	const { failure, close } = useSaveFailure();
	if (!failure) return null;
	return (
		<div role="alertdialog" aria-label="保存の失敗" className="fixed inset-0 z-50 bg-background">
			<FailureLayout
				title="変更を保存できませんでした"
				description={
					failure.full
						? '保存容量が足りません。空きを作ってから、やり直してください。'
						: '保存容量を確かめて、やり直してください。'
				}
				assurance="この画面を閉じると、直前の変更は失われます。"
				back={
					<Button variant="ghost" className="px-0" onClick={close}>
						‹ 戻る
					</Button>
				}
			>
				<LinkButton href={hrefTo.plain('full')}>容量を確かめる</LinkButton>
				<Button size="lg" onClick={failure.retry}>
					もう一度保存する
				</Button>
			</FailureLayout>
		</div>
	);
}

export function UnsupportedBrowserScreen({ onContinue }: { onContinue: () => void }) {
	return (
		<FailureLayout
			title="このブラウザでは使えない機能があります"
			description="切り抜きや色の調整、ゆがみの補正、指を消す処理が使えません。新しい版のブラウザで開くと使える場合があります。"
			assurance="撮影と、撮ったままの画像でのPDF出力は使えます。"
		>
			<Button asChild size="lg" variant="outline" onClick={onContinue}>
				<a href={hrefTo.plain('backup')}>バックアップを作る</a>
			</Button>
			<Button size="lg" onClick={onContinue}>
				使える機能で続ける
			</Button>
		</FailureLayout>
	);
}

export function RecoverScreen({
	bookId,
	pageCount,
	onClose,
}: {
	bookId: string;
	pageCount: number;
	onClose: () => void;
}) {
	const open = (href: string) => () => {
		navigate(href);
		onClose();
	};
	return (
		<FailureLayout
			title="前回の続きから再開します"
			description={`最後に保存できた状態を読み込みました。撮影した${pageCount}ページは残っています。`}
			assurance="保存前の操作は、もう一度行ってください。"
		>
			<Button size="lg" variant="outline" onClick={open(hrefTo.home())}>
				本棚へ
			</Button>
			<Button size="lg" onClick={open(hrefTo.book(bookId))}>
				続きを開く
			</Button>
		</FailureLayout>
	);
}

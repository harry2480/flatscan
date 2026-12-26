import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import {
	Card,
	Note,
	ProgressBar,
	Segmented,
	TwoColumns,
	WarningCard,
	WarningText,
} from '@/components/parts/controls';
import { ToolFrame } from '@/components/parts/frame';
import { type Book, useHistory, useSettings } from '@/components/parts/hooks';
import { PageView } from '@/components/parts/page-view';
import { Button } from '@/components/ui/button';
import { hrefTo } from '@/lib/router';
import { editOcrText, getOcr, saveOcr } from '@/storage/pages';
import type { AppSettings, OcrLanguage, OcrResult, PageRecord } from '@/storage/types';
import { type OcrPlace, startOcr, useOcrQueue } from '@/stores/processing';
import { usesServer } from '@/stores/server-access';
import { queueProgress } from '@/stores/queue';
import { saving } from '@/stores/save-failure';

const SAVE_DELAY_MS = 500;

const DEFAULT_LANGUAGE: Record<AppSettings['preferredLanguage'], OcrLanguage> = {
	mixed: 'mixed',
	japanese: 'horizontal',
	english: 'english',
};

function TextEditor({
	page,
	result,
	language,
	onRead,
}: {
	page: PageRecord;
	result: OcrResult | undefined;
	language: OcrLanguage;
	onRead: () => void;
}) {
	const history = useHistory(result?.text ?? '');
	const [copied, setCopied] = useState(false);
	const pending = useRef<(() => void) | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	// 画面を離れるときも、直前の入力まで保存する
	useEffect(
		() => () => {
			clearTimeout(timer.current);
			pending.current?.();
		},
		[],
	);

	const persist = (text: string) => {
		clearTimeout(timer.current);
		pending.current = () => {
			pending.current = null;
			history.seal();
			void saving(() =>
				result
					? editOcrText(result.id, text)
					: saveOcr(page.id, {
							text,
							language,
							lines: [],
							confidence: null,
							modelVersion: 'manual',
						}),
			);
		};
		timer.current = setTimeout(() => pending.current?.(), SAVE_DELAY_MS);
	};
	const step = (text: string | undefined) => {
		if (text !== undefined) persist(text);
	};

	return (
		<>
			{result?.stale && (
				<WarningCard>
					<WarningText>
						読み取った後に画像を直しました。文字が合っているか確かめてください。
					</WarningText>
					<Button
						variant="outline"
						onClick={() => void saving(() => editOcrText(result.id, history.value))}
					>
						確かめました
					</Button>
				</WarningCard>
			)}
			<textarea
				aria-label="読み取った文字"
				placeholder="まだ読み取っていません。「読み取る」を押すか、ここに入力してください。"
				value={history.value}
				onChange={(event) => {
					setCopied(false);
					history.set(event.target.value, 'typing');
					persist(event.target.value);
				}}
				className="h-[150px] flex-none resize-none rounded-[14px] border bg-card p-3 text-[15px] leading-[1.7]"
			/>
			{result && result.confidence !== null && (
				<Note className="text-xs">
					読み取りの確かさ {result.confidence}%。薄い字や表は誤りやすいので確かめてください。
				</Note>
			)}
			<TwoColumns>
				<Button variant="outline" disabled={!history.canUndo} onClick={() => step(history.undo())}>
					元に戻す
				</Button>
				<Button variant="outline" disabled={!history.canRedo} onClick={() => step(history.redo())}>
					やり直す
				</Button>
			</TwoColumns>
			<TwoColumns>
				<Button
					variant="outline"
					disabled={!history.value}
					onClick={() =>
						void navigator.clipboard.writeText(history.value).then(
							() => setCopied(true),
							() => setCopied(false),
						)
					}
				>
					{copied ? 'コピーしました' : '文字をコピー'}
				</Button>
				<Button variant="outline" disabled={!page.processedImageId} onClick={onRead}>
					{result ? '読み直す' : '読み取る'}
				</Button>
			</TwoColumns>
		</>
	);
}

export function TextScreen({ book, page }: { book: Book; page: PageRecord }) {
	const settings = useSettings();
	const loaded = useLiveQuery(
		async () => ({ pageId: page.id, result: await getOcr(page) }),
		[page.id, page.ocrResultId],
	);
	const [chosen, setChosen] = useState<OcrLanguage | null>(null);
	const [manual, setManual] = useState(false);
	const [place, setPlace] = useState<OcrPlace>('local');
	const { items, stopped, stop, resume } = useOcrQueue();

	if (!loaded || loaded.pageId !== page.id) return null;
	const { result } = loaded;
	const language = chosen ?? result?.language ?? DEFAULT_LANGUAGE[settings.preferredLanguage];
	const progress = queueProgress(items);
	const own = items.find((item) => item.pageId === page.id);
	const failed = own?.status === 'failed' && !manual;
	const server = usesServer(settings, 'ocr');
	const read = (pageIds: string[], where = server ? place : 'local') => {
		setManual(false);
		startOcr(pageIds, language, where);
	};
	const ready = book.pages.filter((p) => p.processedImageId).map((p) => p.id);

	return (
		<ToolFrame
			title="文字"
			active="text"
			back={{ href: hrefTo.page(page.projectId, page.id), label: '‹ 戻る' }}
			bookId={page.projectId}
			pageId={page.id}
			canvas={<PageView page={page} original={false} />}
		>
			{failed ? (
				<>
					<WarningCard>
						<WarningText>
							このページの文字を読み取れませんでした。画像はそのまま残っています。
						</WarningText>
						{own.reason && <Note>{own.reason}。</Note>}
					</WarningCard>
					<Button className="flex-none" onClick={() => read([page.id])}>
						もう一度読み取る
					</Button>
					{server && place === 'server' && (
						<Button
							variant="outline"
							className="flex-none"
							onClick={() => {
								setPlace('local');
								read([page.id], 'local');
							}}
						>
							端末の中で読み取る
						</Button>
					)}
					<Button variant="outline" className="flex-none" onClick={() => setManual(true)}>
						自分で入力する
					</Button>
				</>
			) : (
				<>
					<Segmented
						label="読み取り方"
						value={language}
						options={[
							{ value: 'horizontal', label: '横書き' },
							{ value: 'vertical', label: '縦書き' },
							{ value: 'english', label: '英語' },
							{ value: 'mixed', label: '日英混在' },
						]}
						onChange={setChosen}
					/>
					{server && (
						<>
							<Segmented
								label="読み取る場所"
								value={place}
								options={[
									{ value: 'local', label: '端末の中' },
									{ value: 'server', label: 'サーバー' },
								]}
								onChange={setPlace}
							/>
							{place === 'server' && (
								<Note className="text-xs">「読み取る」を押すと、ページの画像を送ります。</Note>
							)}
						</>
					)}
					<TextEditor
						// 読み直したときだけ入力欄を作り直し、編集中の履歴は残す
						key={`${page.id}:${result?.id}:${own?.status === 'done'}`}
						page={page}
						result={result}
						language={language}
						onRead={() => read([page.id])}
					/>
					{progress.active ? (
						<Card>
							<div role="status" className="text-sm leading-[1.7] font-bold">
								{stopped
									? `中止しました（${progress.finished} / ${progress.total}ページ）`
									: `${progress.finished} / ${progress.total}ページを読み取っています`}
							</div>
							<ProgressBar label="読み取りの進み具合" value={progress.finished / progress.total} />
							{stopped ? (
								<Button onClick={resume}>残りを続ける</Button>
							) : (
								<Button variant="outline" onClick={stop}>
									中止する
								</Button>
							)}
						</Card>
					) : (
						<Button
							className="min-h-12 flex-none"
							disabled={ready.length === 0}
							onClick={() => read(ready)}
						>
							全{book.pages.length}ページを読み取る
						</Button>
					)}
				</>
			)}
		</ToolFrame>
	);
}

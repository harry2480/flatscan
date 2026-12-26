import { useLiveQuery } from 'dexie-react-hooks';
import { Card, CardTitle, Note, ProgressBar } from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { Button } from '@/components/ui/button';
import { hrefTo } from '@/lib/router';
import { cn } from '@/lib/utils';
import { listProjects } from '@/storage/library';
import {
	ocrPlaceOf,
	type OcrPlace,
	retryWithLowerQuality,
	useOcrQueue,
	useRenderQueue,
} from '@/stores/processing';
import { type QueueItem, queueProgress, type QueueState } from '@/stores/queue';

type Names = Map<string, string>;

function statusOf(item: QueueItem, stopped: boolean): [string, string] {
	switch (item.status) {
		case 'done':
			return ['完了', 'text-success'];
		case 'failed':
			return [`失敗：${item.reason}`, 'text-failure'];
		case 'running':
			return ['処理中', 'text-primary'];
		case 'waiting':
			return [stopped ? '中止' : '待機中', 'text-muted-foreground'];
	}
}

function QueueCards({
	title,
	queue,
	names,
	placeOf = () => 'local',
	retry,
}: {
	title: string;
	queue: QueueState;
	names: Names;
	placeOf?: (pageId: string) => OcrPlace;
	retry: { label: string; note: string; run: (pageIds: string[]) => void };
}) {
	const { items, stopped, stop, resume } = queue;
	if (items.length === 0) return null;
	const { finished, total, active, failed } = queueProgress(items);
	const current =
		items.find((i) => i.status === 'running') ??
		items.find((i) => i.status === 'waiting') ??
		items[items.length - 1];
	const resends = failed.some((item) => placeOf(item.pageId) === 'server');
	const nameOf = (id: string) => names.get(id) ?? '削除したページ';
	return (
		<>
			<Card>
				<CardTitle>{!active ? '処理が終わりました' : stopped ? '中止しました' : title}</CardTitle>
				<ProgressBar label={title} value={finished / total} />
				<Note>
					{finished} / {total}ページ・
					{placeOf(current.pageId) === 'server' ? 'サーバーで処理' : '端末の中で処理'}
				</Note>
				{active && !stopped && (
					<Button variant="outline" onClick={stop}>
						中止する
					</Button>
				)}
				{active && stopped && (
					<>
						<Note>終わったページはそのまま残っています。</Note>
						<Button onClick={resume}>残りを続ける</Button>
					</>
				)}
			</Card>
			<Card>
				{items.map((item) => {
					const [label, color] = statusOf(item, stopped);
					return (
						<div
							key={item.pageId}
							className="flex min-h-9 items-center justify-between gap-3 border-b text-sm"
						>
							<span className="min-w-0 truncate">{nameOf(item.pageId)}</span>
							<span className={cn('flex-none font-bold', color)}>{label}</span>
						</div>
					);
				})}
			</Card>
			{failed.length > 0 && (
				<Card>
					<p className="text-sm leading-[1.7]">
						{failed.length === 1 ? nameOf(failed[0].pageId) : `失敗した${failed.length}ページ`}
						{retry.note}
					</p>
					<Button onClick={() => retry.run(failed.map((item) => item.pageId))}>
						{resends ? `画像を送って${retry.label}` : retry.label}
					</Button>
				</Card>
			)}
		</>
	);
}

export function ProgressScreen() {
	const render = useRenderQueue();
	const ocr = useOcrQueue();
	const names =
		useLiveQuery(async () => {
			const projects = await listProjects();
			return new Map(
				projects.flatMap((p) =>
					p.pageIds.map((id, i): [string, string] => [id, `${p.name}・${i + 1}ページ`]),
				),
			);
		}) ?? new Map<string, string>();
	return (
		<ListFrame
			title="処理の状況"
			active="settings"
			back={{ href: hrefTo.plain('settings'), label: '‹ 設定' }}
		>
			{render.items.length + ocr.items.length === 0 && (
				<Card>
					<CardTitle>処理しているページはありません</CardTitle>
				</Card>
			)}
			<QueueCards
				title="ページを整えています"
				queue={render}
				names={names}
				retry={{
					label: '画質を下げてやり直す',
					note: 'は元の画像が残っています。',
					run: (ids) => void retryWithLowerQuality(ids),
				}}
			/>
			<QueueCards
				title="文字を読み取っています"
				queue={ocr}
				names={names}
				placeOf={ocrPlaceOf}
				retry={{
					label: 'もう一度読み取る',
					note: 'の画像はそのまま残っています。',
					run: (ids) => ocr.add(ids),
				}}
			/>
		</ListFrame>
	);
}

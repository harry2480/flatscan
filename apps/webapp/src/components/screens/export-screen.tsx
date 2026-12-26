import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import {
	Card,
	Note,
	ProgressBar,
	RangeRow,
	Segmented,
	WarningCard,
	WarningText,
} from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import type { Book } from '@/components/parts/hooks';
import { Thumbnail } from '@/components/parts/page-image';
import { Button } from '@/components/ui/button';
import { exportPages } from '@/export/exporter';
import type { ExportFormat, ExportPage, PaperSize } from '@/export/types';
import { downloadBlob } from '@/lib/download';
import { hrefTo } from '@/lib/router';
import { db } from '@/storage/db';
import { getImage, getOcr } from '@/storage/pages';
import { needsCheck } from '@/storage/review';
import type { PageRecord } from '@/storage/types';
import { useSelectedPages } from '@/stores/selection';

const NAMES: Record<ExportFormat, string> = {
	pdf: 'PDF',
	'searchable-pdf': '検索できるPDF',
	jpeg: 'JPEG',
	png: 'PNG',
	txt: 'テキスト',
};

type Range = 'all' | 'selected' | 'range';

async function toExportPage(page: PageRecord): Promise<ExportPage> {
	const ocr = await getOcr(page);
	return {
		image: async () => {
			const image = await getImage(page.processedImageId ?? page.originalImageId);
			if (!image) throw new Error('画像が見つかりません');
			return image;
		},
		text: ocr?.text ?? '',
		lines: ocr?.lines ?? [],
	};
}

/** 文字を使う形式で、読み取りが足りないページと確認し直すページを数える */
function useTextStatus(pages: PageRecord[]) {
	const ids = pages.map((p) => p.ocrResultId ?? '');
	return useLiveQuery(async () => {
		const results = await db.ocrResults.bulkGet(ids);
		return {
			unread: results.filter((r) => !r).length,
			stale: results.filter((r) => r?.stale).length,
		};
	}, [ids.join()]);
}

export function ExportScreen({ book }: { book: Book }) {
	const { project, pages } = book;
	const total = pages.length;
	const selected = useSelectedPages(project.id, project.pageIds);
	const [format, setFormat] = useState<ExportFormat>('pdf');
	const [range, setRange] = useState<Range>(selected.length > 0 ? 'selected' : 'all');
	const [from, setFrom] = useState('1');
	const [to, setTo] = useState(String(total));
	const [name, setName] = useState(project.name);
	const [quality, setQuality] = useState(80);
	const [paper, setPaper] = useState<PaperSize>('a4');
	const [zip, setZip] = useState(true);
	const [state, setState] = useState<'idle' | 'working' | 'saved' | 'failed'>('idle');
	const [done, setDone] = useState(0);
	const controller = useRef<AbortController>(null);

	const [a, b] = [Number(from), Number(to)];
	const inRange = [a, b].every((n) => Number.isInteger(n) && n >= 1 && n <= total) && a <= b;
	const badRange = range === 'range' && !inRange;
	const target =
		range === 'all'
			? pages
			: range === 'selected'
				? pages.filter((p) => selected.includes(p.id))
				: inRange
					? pages.slice(a - 1, b)
					: [];
	const usesText = format === 'searchable-pdf' || format === 'txt';
	const text = useTextStatus(target);
	const toCheck = target.filter(needsCheck).length;
	const unprocessed = target.filter((p) => !p.processedImageId).length;

	/** 内容を変えたら、前の結果の表示を消す */
	const change =
		<T,>(set: (value: T) => void) =>
		(value: T) => {
			set(value);
			setState('idle');
		};

	const save = async () => {
		controller.current = new AbortController();
		const { signal } = controller.current;
		setState('working');
		setDone(0);
		try {
			const files = await exportPages(await Promise.all(target.map(toExportPage)), {
				format,
				fileName: name,
				quality,
				paper,
				zip,
				signal,
				onProgress: setDone,
			});
			signal.throwIfAborted();
			for (const file of files) downloadBlob(file.blob, file.name);
			setState('saved');
		} catch {
			setState(signal.aborted ? 'idle' : 'failed');
		}
	};

	const numberInput = (value: string, set: (value: string) => void, label: string) => (
		<input
			type="number"
			min={1}
			max={total}
			value={value}
			aria-label={label}
			onChange={(event) => change(set)(event.target.value)}
			className="h-10 w-[72px] rounded-[10px] border px-2"
		/>
	);

	return (
		<ListFrame
			title="出力"
			active="export"
			back={{ href: hrefTo.book(project.id), label: '‹ 戻る' }}
			bookId={project.id}
		>
			<Card>
				<Note className="font-bold">形式</Note>
				<Segmented
					label="形式"
					value={format}
					options={[
						{ value: 'pdf', label: 'PDF' },
						{ value: 'searchable-pdf', label: '検索PDF' },
						{ value: 'jpeg', label: 'JPEG' },
						{ value: 'png', label: 'PNG' },
						{ value: 'txt', label: 'TXT' },
					]}
					onChange={change(setFormat)}
				/>
				<Note className="font-bold">出すページ</Note>
				<Segmented
					label="出すページ"
					value={range}
					options={[
						{ value: 'all', label: 'すべて' },
						{
							value: 'selected',
							label: selected.length > 0 ? `選んだ${selected.length}枚` : '選んだページ',
							disabled: selected.length === 0,
						},
						{ value: 'range', label: '範囲' },
					]}
					onChange={change(setRange)}
				/>
				{range === 'range' && (
					<div className="flex items-center gap-2 text-sm">
						{numberInput(from, setFrom, '最初のページ')}
						から
						{numberInput(to, setTo, '最後のページ')}
						まで
					</div>
				)}
				{badRange && (
					<p role="alert" className="text-[13px] leading-[1.7] text-destructive">
						1〜{total}の範囲で、前の番号が小さくなるように入力してください。
					</p>
				)}
			</Card>
			<Card>
				<p className="text-sm leading-[1.7] font-bold">
					{target.length}ページを{NAMES[format]}にします
				</p>
				<div role="group" aria-label="出力の見本" className="flex gap-2">
					{target.slice(0, 4).map((page) => (
						<Thumbnail
							key={page.id}
							imageId={page.thumbnailId ?? page.originalImageId}
							className="h-[104px] w-[74px] border"
						/>
					))}
				</div>
				{toCheck > 0 && (
					<Note className="font-bold text-warning">
						確認が必要なページが{toCheck}ページあります。
					</Note>
				)}
				{unprocessed > 0 && (
					<Note className="font-bold text-warning">
						{unprocessed}ページはまだ補正していないため、元の画像を使います。
					</Note>
				)}
				{usesText && text && text.unread > 0 && (
					<Note className="font-bold text-warning">
						{text.unread}ページは文字を読み取っていません。そのページの文字は入りません。
					</Note>
				)}
				{usesText && text && text.stale > 0 && (
					<Note className="font-bold text-warning">
						{text.stale}
						ページは、読み取った後に画像を直しています。文字を確かめてください。
					</Note>
				)}
				<label className="flex flex-col gap-1 text-[13px] text-muted-foreground">
					ファイル名
					<input
						type="text"
						value={name}
						onChange={(event) => change(setName)(event.target.value)}
						className="h-11 rounded-xl border px-3 text-base text-foreground"
					/>
				</label>
				{format !== 'txt' && format !== 'png' && (
					<RangeRow label="画質" value={quality} onChange={change(setQuality)} />
				)}
				{(format === 'pdf' || format === 'searchable-pdf') && (
					<>
						<Note className="font-bold">用紙の大きさ</Note>
						<Segmented
							label="用紙の大きさ"
							value={paper}
							options={[
								{ value: 'a4', label: 'A4' },
								{ value: 'b5', label: 'B5' },
								{ value: 'image', label: '画像と同じ' },
							]}
							onChange={change(setPaper)}
						/>
					</>
				)}
				{(format === 'jpeg' || format === 'png') && (
					<label className="flex min-h-10 items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={zip}
							onChange={(event) => change(setZip)(event.target.checked)}
							className="size-4"
						/>
						1つのZIPにまとめる
					</label>
				)}
			</Card>
			{state === 'failed' && (
				<WarningCard>
					<div role="alert">
						<WarningText>
							{NAMES[format]}を作れませんでした。本のデータはそのまま残っています。
						</WarningText>
					</div>
				</WarningCard>
			)}
			{state === 'saved' && (
				<p role="status" className="text-sm font-bold">
					保存しました。端末の「ダウンロード」を確認してください。
				</p>
			)}
			{state === 'working' ? (
				<Card>
					<p role="status" className="text-sm font-bold">
						{done} / {target.length}ページを作っています
					</p>
					<ProgressBar label="出力の進み具合" value={done / target.length} />
					<Button variant="outline" onClick={() => controller.current?.abort()}>
						中止する
					</Button>
				</Card>
			) : (
				<Button
					size="lg"
					className="flex-none"
					disabled={badRange || target.length === 0}
					onClick={() => void save()}
				>
					{state === 'failed' ? 'もう一度作る' : '保存する'}
				</Button>
			)}
		</ListFrame>
	);
}

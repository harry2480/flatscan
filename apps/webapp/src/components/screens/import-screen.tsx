import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Card, Note, Segmented } from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { useIsDesktop } from '@/components/parts/hooks';
import { Button } from '@/components/ui/button';
import { type Destination, hrefTo, navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import { listProjects } from '@/storage/library';
import type { CaptureMode } from '@/storage/types';
import { intake } from '@/stores/intake';
import { saving } from '@/stores/save-failure';
import { LinkButton } from './failure-screen';

type Check = 'ok' | 'unsupported' | 'broken';

const RESULT: Record<Check, string> = {
	ok: '追加できます',
	unsupported: '対応していない形式',
	broken: '画像が壊れています',
};
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

async function check(file: File): Promise<Check> {
	if (!TYPES.includes(file.type)) return 'unsupported';
	try {
		const bitmap = await createImageBitmap(file);
		bitmap.close();
		return 'ok';
	} catch {
		return 'broken';
	}
}

export function ImportScreen({ to }: { to: Destination }) {
	const desktop = useIsDesktop();
	const books = useLiveQuery(listProjects);
	const [files, setFiles] = useState<{ file: File; result: Check }[]>([]);
	const [checking, setChecking] = useState(false);
	const [adding, setAdding] = useState(false);
	const [intoExisting, setIntoExisting] = useState(to.bookId !== undefined);
	const [mode, setMode] = useState<CaptureMode>('book');

	// 追加先の本が決まっていなければ、最後に使った本を選べるようにする
	const existing =
		books?.find((b) => b.id === to.bookId) ??
		books?.toSorted((a, b) => b.updatedAt - a.updatedAt).at(0);
	const accepted = files.filter(({ result }) => result === 'ok').map(({ file }) => file);

	const select = async (list: FileList | null) => {
		if (!list) return;
		setChecking(true);
		const results: typeof files = [];
		// 大きな写真を同時に開くとメモリが足りなくなるため、1 枚ずつ確かめる
		for (const file of list) results.push({ file, result: await check(file) });
		setFiles(results);
		setChecking(false);
	};
	const add = async () => {
		setAdding(true);
		const destination = !intoExisting
			? { folderId: to.folderId }
			: existing?.id === to.bookId
				? to
				: { bookId: existing?.id };
		const result = await saving(() =>
			intake(
				accepted.map((file) => ({ blob: file, name: file.name })),
				destination,
				mode,
			),
		);
		setAdding(false);
		if (result) navigate(hrefTo.book(result.bookId), { replace: true });
	};

	const back = to.bookId
		? { href: hrefTo.book(to.bookId), label: '‹ 戻る' }
		: { href: hrefTo.home(to.folderId), label: '‹ 本棚' };
	return (
		<ListFrame title="写真の取り込み" active="home" back={back} bookId={to.bookId}>
			<Card>
				<label className="flex flex-col gap-2 text-sm font-bold">
					写真を選ぶ（JPEG・PNG・WebP、複数可）
					<input
						type="file"
						multiple
						accept={TYPES.join()}
						onChange={(event) => void select(event.target.files)}
						className="max-w-full font-normal"
					/>
				</label>
				{desktop && (
					<Button asChild variant="ghost" className="self-start px-0">
						<a href={hrefTo.capture(to)}>カメラで撮る</a>
					</Button>
				)}
			</Card>
			<Card>
				<Note className="font-bold">追加先</Note>
				<Segmented
					label="追加先"
					value={intoExisting && existing ? 'existing' : 'new'}
					options={[
						{ value: 'new', label: '新しい本' },
						...(existing ? [{ value: 'existing' as const, label: existing.name }] : []),
					]}
					onChange={(value) => setIntoExisting(value === 'existing')}
				/>
				<Note className="font-bold">写っているもの</Note>
				<Segmented
					label="写っているもの"
					value={mode}
					options={[
						{ value: 'document', label: '書類' },
						{ value: 'book', label: '書籍' },
						{ value: 'spread', label: '見開き' },
					]}
					onChange={setMode}
				/>
			</Card>
			{checking && (
				<p role="status" className="text-sm font-bold">
					写真を確かめています…
				</p>
			)}
			{!checking && files.length > 0 && (
				<Card>
					<p role="status" className="text-sm leading-[1.7] font-bold">
						取り込み結果{'　'}成功{accepted.length}件・除外{files.length - accepted.length}件
					</p>
					{files.map(({ file, result }, i) => (
						<div
							key={`${i}-${file.name}`}
							className="flex min-h-11 items-center justify-between gap-3 border-b text-sm"
						>
							<span className="min-w-0 truncate">{file.name}</span>
							<span
								className={cn(
									'flex-none text-[13px] font-bold',
									result === 'ok' ? 'text-success' : 'text-failure',
								)}
							>
								{RESULT[result]}
							</span>
						</div>
					))}
				</Card>
			)}
			<Button
				size="lg"
				className="flex-none"
				disabled={accepted.length === 0 || checking || adding}
				onClick={() => void add()}
			>
				{adding
					? '保存しています…'
					: accepted.length > 0
						? `${accepted.length}件を追加する`
						: '写真を選んでください'}
			</Button>
			{to.bookId && <LinkButton href={hrefTo.book(to.bookId)}>やめる</LinkButton>}
		</ListFrame>
	);
}

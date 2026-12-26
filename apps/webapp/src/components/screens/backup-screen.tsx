import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import {
	Card,
	CardTitle,
	Note,
	TwoColumns,
	WarningCard,
	WarningText,
} from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { Button } from '@/components/ui/button';
import { downloadBlob } from '@/lib/download';
import { dateStamp, formatBytes } from '@/lib/format';
import { hrefTo } from '@/lib/router';
import {
	BackupError,
	createBackup,
	type OpenedBackup,
	openBackup,
	summarizeLibrary,
} from '@/storage/backup';
import { resumePending, useRenderQueue } from '@/stores/processing';
import { saving } from '@/stores/save-failure';
import { LinkButton } from './failure-screen';

const ERRORS = {
	format: 'FlatScan のバックアップファイルではありません。',
	version: '新しい版で作られたバックアップです。アプリを更新してから復元してください。',
	truncated: 'ファイルが途中で切れているか、壊れています。',
};

type Restore =
	| { step: 'idle' }
	| { step: 'reading' }
	| { step: 'failed'; message: string }
	| { step: 'picked'; name: string; backup: OpenedBackup }
	| { step: 'restoring' }
	| { step: 'done'; message: string };

export function BackupScreen() {
	const summary = useLiveQuery(summarizeLibrary);
	const [making, setMaking] = useState<'idle' | 'making' | 'made' | 'failed'>('idle');
	const [restore, setRestore] = useState<Restore>({ step: 'idle' });
	const input = useRef<HTMLInputElement>(null);

	const make = async () => {
		setMaking('making');
		try {
			downloadBlob(await createBackup(), `flatscan-backup-${dateStamp()}.flatscan`);
			setMaking('made');
		} catch {
			setMaking('failed');
		}
	};
	const pick = async (file: File | undefined) => {
		if (!file) return;
		setRestore({ step: 'reading' });
		try {
			setRestore({ step: 'picked', name: file.name, backup: await openBackup(file) });
		} catch (error) {
			const reason = error instanceof BackupError ? error.reason : 'truncated';
			setRestore({ step: 'failed', message: ERRORS[reason] });
		}
	};
	const run = async (backup: OpenedBackup) => {
		setRestore({ step: 'restoring' });
		const ok = await saving(async () => {
			await backup.restore();
			setRestore({
				step: 'done',
				message: `本${backup.projectCount}冊とフォルダ${backup.folderCount}つを追加しました。`,
			});
			await resumePending();
			return true;
		});
		if (!ok) {
			setRestore({ step: 'failed', message: '復元できませんでした。今ある本は変わっていません。' });
		}
	};
	const processing = useRenderQueue((state) => state.items.some((i) => i.status === 'running'));

	return (
		<ListFrame
			title="バックアップ"
			active="backup"
			back={{ href: hrefTo.plain('settings'), label: '‹ 設定' }}
		>
			<WarningCard>
				<WarningText>
					データはこのブラウザの中だけにあります。ブラウザのデータを消すと、本も消えます。
				</WarningText>
			</WarningCard>
			<Card>
				<CardTitle>保存する内容</CardTitle>
				{summary && (
					<p className="text-sm leading-[1.7]">
						本{summary.projectCount}冊・{summary.pageCount}ページ、フォルダ{summary.folderCount}
						つ、直した内容、読み取った文字
						<br />
						大きさの目安：約{formatBytes(summary.size)}
					</p>
				)}
				{processing && <Note>処理中のページは、元の画像だけが入ることがあります。</Note>}
				{making === 'failed' && (
					<p role="alert" className="text-[13px] leading-[1.7] text-destructive">
						バックアップを作れませんでした。本のデータはそのまま残っています。
					</p>
				)}
				{making === 'made' ? (
					<p role="status" className="text-sm font-bold">
						ファイルを作りました。別の端末やクラウドの保管先へ移してください。
					</p>
				) : (
					<Button
						size="lg"
						disabled={making === 'making' || !summary?.projectCount}
						onClick={() => void make()}
					>
						{making === 'making' ? '作っています…' : 'バックアップを作る'}
					</Button>
				)}
			</Card>
			<Card>
				<CardTitle>復元する</CardTitle>
				<Note>今ある本は消さずに、追加します。</Note>
				<input
					ref={input}
					type="file"
					accept=".flatscan"
					aria-label="バックアップファイル"
					className="hidden"
					onChange={(event) => {
						void pick(event.target.files?.[0]);
						event.target.value = '';
					}}
				/>
				{restore.step === 'failed' && (
					<p role="alert" className="text-[13px] leading-[1.7] text-destructive">
						{restore.message}
					</p>
				)}
				{(restore.step === 'idle' || restore.step === 'failed') && (
					<Button variant="outline" size="lg" onClick={() => input.current?.click()}>
						バックアップファイルを選ぶ
					</Button>
				)}
				{(restore.step === 'reading' || restore.step === 'restoring') && (
					<p role="status" className="text-sm font-bold">
						{restore.step === 'reading' ? '確かめています…' : '復元しています…'}
					</p>
				)}
				{restore.step === 'picked' && (
					<>
						<p className="text-sm leading-[1.7] break-all">
							{restore.name}
							<br />本{restore.backup.projectCount}冊・フォルダ{restore.backup.folderCount}つ
						</p>
						<TwoColumns>
							<Button variant="outline" onClick={() => setRestore({ step: 'idle' })}>
								やめる
							</Button>
							<Button onClick={() => void run(restore.backup)}>追加して復元</Button>
						</TwoColumns>
					</>
				)}
				{restore.step === 'done' && (
					<>
						<p role="status" className="text-sm font-bold">
							{restore.message}
						</p>
						<LinkButton href={hrefTo.home()} primary>
							本棚で見る
						</LinkButton>
					</>
				)}
			</Card>
		</ListFrame>
	);
}

import { type ReactNode, useState } from 'react';
import { checkServer, isAllowedServer } from '@/ai/server';
import { CapacityInfo } from '@/components/parts/capacity';
import {
	Card,
	CardTitle,
	CheckRow,
	Note,
	Segmented,
	TwoColumns,
} from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { useSettings } from '@/components/parts/hooks';
import { Icon } from '@/components/parts/icon';
import { useServerTask } from '@/components/parts/use-server-task';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { hrefTo } from '@/lib/router';
import { updateSettings } from '@/storage/settings';
import type { AppSettings, ServerTask } from '@/storage/types';
import { SERVER_REASONS, stopServerOcr } from '@/stores/processing';
import { usesServer } from '@/stores/server-access';
import { saving } from '@/stores/save-failure';

function MenuLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a href={href} className="flex min-h-12 items-center justify-between text-[15px]">
			{children}
			<Icon name="chevron" className="size-4" />
		</a>
	);
}

const TASKS: { value: ServerTask; label: string }[] = [
	{ value: 'curve', label: 'ゆがみの補正' },
	{ value: 'repair', label: '指を消す' },
	{ value: 'ocr', label: '文字の読み取り' },
];

type Update = (changes: Parameters<typeof updateSettings>[0]) => void;

/** つながるかを確かめてから、サーバーの設定を保存する */
function ServerForm({
	settings,
	update,
	onClose,
}: {
	settings: AppSettings;
	update: Update;
	onClose: () => void;
}) {
	const [url, setUrl] = useState(settings.server.url);
	const [token, setToken] = useState(settings.server.token);
	const [problem, setProblem] = useState<string | null>(null);
	const { running, run, stop } = useServerTask();
	const connect = () => {
		if (!isAllowedServer(url)) {
			setProblem('https:// で始まるアドレスを入れてください');
			return;
		}
		setProblem(null);
		void run(
			async (signal) => {
				await checkServer({ url, token }, signal);
				update({ processingMode: 'server', server: { ...settings.server, url, token } });
				onClose();
			},
			(reason) => setProblem(SERVER_REASONS[reason]),
		);
	};
	return (
		<form
			className="flex flex-col gap-2.5"
			onSubmit={(event) => {
				event.preventDefault();
				connect();
			}}
		>
			<Note className="font-bold text-warning">
				サーバーを使うと、処理する画像が外へ送られます。送るのは、サーバーでの処理を選んでボタンを押したときだけです。
			</Note>
			<label className="flex flex-col gap-1 text-[13px]">
				サーバーのアドレス
				<Input
					type="url"
					required
					placeholder="https://"
					value={url}
					onChange={(event) => setUrl(event.target.value.trim())}
				/>
			</label>
			<label className="flex flex-col gap-1 text-[13px]">
				アクセスキー
				<Input
					type="password"
					required
					autoComplete="off"
					value={token}
					onChange={(event) => setToken(event.target.value.trim())}
				/>
			</label>
			{problem && (
				<p role="alert" className="text-[13px] text-destructive">
					{problem}。
				</p>
			)}
			<TwoColumns>
				<Button
					type="button"
					variant="outline"
					onClick={() => {
						stop();
						onClose();
					}}
				>
					やめる
				</Button>
				<Button type="submit" disabled={running}>
					{running ? '確かめています…' : '送ることに同意'}
				</Button>
			</TwoColumns>
		</form>
	);
}

function ProcessingPlace({ settings, update }: { settings: AppSettings; update: Update }) {
	const [asking, setAsking] = useState(false);
	const { processingMode, server } = settings;
	return (
		<Card>
			<CardTitle>画像の処理をする場所</CardTitle>
			<Segmented
				label="画像の処理をする場所"
				value={asking ? 'server' : processingMode}
				options={[
					{ value: 'local', label: '端末の中' },
					{ value: 'server', label: 'サーバー' },
				]}
				onChange={(value) => {
					setAsking(value === 'server' && processingMode !== 'server');
					if (value === 'local') update({ processingMode: 'local' });
				}}
			/>
			{asking && (
				<ServerForm settings={settings} update={update} onClose={() => setAsking(false)} />
			)}
			{!asking && processingMode === 'local' && <Note>画像を外へ送りません。</Note>}
			{!asking && processingMode === 'server' && (
				<>
					<Note>
						{new URL(server.url).host}
						を使います。撮影と取り込みのときは送らず、選んだ処理のボタンを押したときだけ送ります。
					</Note>
					<div role="group" aria-label="サーバーを使う処理" className="flex flex-wrap gap-x-3.5">
						{TASKS.map(({ value, label }) => (
							<CheckRow
								key={value}
								label={label}
								checked={server.tasks.includes(value)}
								onChange={(on) =>
									update({
										server: {
											...server,
											tasks: on
												? [...server.tasks, value]
												: server.tasks.filter((task) => task !== value),
										},
									})
								}
							/>
						))}
					</div>
					<Button variant="outline" onClick={() => setAsking(true)}>
						サーバーを変える
					</Button>
				</>
			)}
		</Card>
	);
}

export function SettingsScreen() {
	const settings = useSettings();
	const update: Update = (changes) =>
		void saving(async () => {
			await updateSettings(changes);
			if (!usesServer({ ...settings, ...changes }, 'ocr')) stopServerOcr();
		});
	return (
		<ListFrame title="設定" active="settings" back={{ href: hrefTo.home(), label: '‹ 本棚' }}>
			<ProcessingPlace settings={settings} update={update} />
			<Card>
				<CardTitle>文字の読み取り</CardTitle>
				<Segmented
					label="文字の読み取り"
					value={settings.preferredLanguage}
					options={[
						{ value: 'mixed', label: '日英混在' },
						{ value: 'japanese', label: '日本語' },
						{ value: 'english', label: '英語' },
					]}
					onChange={(preferredLanguage) => update({ preferredLanguage })}
				/>
			</Card>
			<Card>
				<CardTitle>保存する画質</CardTitle>
				<Segmented
					label="保存する画質"
					value={settings.outputQuality}
					options={[
						{ value: 'light', label: '軽め' },
						{ value: 'standard', label: '標準' },
						{ value: 'high', label: '高画質' },
					]}
					onChange={(outputQuality) => update({ outputQuality })}
				/>
			</Card>
			<Card>
				<CapacityInfo />
				<MenuLink href={hrefTo.plain('backup')}>バックアップと復元</MenuLink>
				<MenuLink href={hrefTo.plain('progress')}>処理の状況</MenuLink>
			</Card>
		</ListFrame>
	);
}

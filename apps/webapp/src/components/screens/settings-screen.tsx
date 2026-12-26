import { type ReactNode, useState } from 'react';
import { CapacityInfo } from '@/components/parts/capacity';
import { Card, CardTitle, Note, Segmented, TwoColumns } from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { useSettings } from '@/components/parts/hooks';
import { Icon } from '@/components/parts/icon';
import { Button } from '@/components/ui/button';
import { hrefTo } from '@/lib/router';
import { updateSettings } from '@/storage/settings';
import { saving } from '@/stores/save-failure';

function MenuLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a href={href} className="flex min-h-12 items-center justify-between text-[15px]">
			{children}
			<Icon name="chevron" className="size-4" />
		</a>
	);
}

export function SettingsScreen() {
	const settings = useSettings();
	const [server, setServer] = useState<'closed' | 'asking' | 'unavailable'>('closed');
	const update = (changes: Parameters<typeof updateSettings>[0]) =>
		void saving(() => updateSettings(changes));
	return (
		<ListFrame title="設定" active="settings" back={{ href: hrefTo.home(), label: '‹ 本棚' }}>
			<Card>
				<CardTitle>画像の処理をする場所</CardTitle>
				<Segmented
					label="画像の処理をする場所"
					value={settings.processingMode}
					options={[
						{ value: 'local', label: '端末の中' },
						{ value: 'server', label: 'サーバー' },
					]}
					onChange={(value: 'local' | 'server') =>
						setServer(value === 'server' ? 'asking' : 'closed')
					}
				/>
				{server === 'closed' && <Note>画像を外へ送りません。</Note>}
				{server === 'asking' && (
					<>
						<Note className="font-bold text-warning">
							サーバーを使うと、処理する画像が外へ送られます。
						</Note>
						<TwoColumns>
							<Button variant="outline" onClick={() => setServer('closed')}>
								やめる
							</Button>
							<Button onClick={() => setServer('unavailable')}>送ることに同意</Button>
						</TwoColumns>
					</>
				)}
				{server === 'unavailable' && (
					<div role="status">
						<Note className="font-bold text-warning">
							サーバーでの処理はまだ用意していません。端末の中で処理を続けます。画像は送っていません。
						</Note>
					</div>
				)}
			</Card>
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

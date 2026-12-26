import { CapacityInfo } from '@/components/parts/capacity';
import { Card, CardTitle, Note, WarningCard, WarningText } from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { hrefTo } from '@/lib/router';
import { LinkButton } from './failure-screen';

export function FullScreen() {
	return (
		<ListFrame
			title="容量が足りません"
			active="settings"
			back={{ href: hrefTo.capture(), label: '‹ 撮影' }}
		>
			<WarningCard>
				<WarningText>これ以上撮ると保存できないおそれがあります。</WarningText>
				<p className="text-sm leading-[1.7]">撮影済みのページは保存されています。</p>
			</WarningCard>
			<Card>
				<CapacityInfo />
			</Card>
			<Card>
				<CardTitle>空きを作る</CardTitle>
				<Note>先にバックアップを作ってから、使い終わった本を削除してください。</Note>
				<LinkButton href={hrefTo.plain('backup')} primary>
					バックアップを作る
				</LinkButton>
				<LinkButton href={hrefTo.selectBooks()}>削除する本を選ぶ</LinkButton>
			</Card>
		</ListFrame>
	);
}

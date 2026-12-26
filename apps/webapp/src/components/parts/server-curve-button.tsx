import { Button } from '@/components/ui/button';
import { hrefTo, navigate } from '@/lib/router';
import type { PageRecord } from '@/storage/types';
import { flattenOnServer } from '@/stores/server-tasks';
import { useServerTask } from './use-server-task';

/** 押したときだけ、このページの画像をサーバーへ送ってゆがみを直す */
export function ServerCurveButton({ page }: { page: PageRecord }) {
	const { running, run, stop } = useServerTask();
	if (running) {
		return (
			<Button variant="outline" onClick={stop}>
				<span role="status">サーバーで処理中…</span>中止する
			</Button>
		);
	}
	return (
		<Button
			variant="outline"
			onClick={() =>
				void run(
					(signal) => flattenOnServer(page, signal),
					(reason) => navigate(hrefTo.failure(reason, { bookId: page.projectId, pageId: page.id })),
				)
			}
		>
			画像を送ってサーバーで直す
		</Button>
	);
}

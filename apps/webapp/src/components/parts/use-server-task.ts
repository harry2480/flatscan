import { useEffect, useRef, useState } from 'react';
import { ServerError, type ServerFailure } from '@/ai/server';

/** サーバーへ 1 回だけ頼む処理。画面を離れるか「中止する」を押すと、送信を止めて結果を捨てる */
export function useServerTask() {
	const [running, setRunning] = useState(false);
	const controller = useRef<AbortController>(undefined);
	useEffect(() => () => controller.current?.abort(), []);

	/** 失敗したら onFailure に種類を渡す。中止したときは何もしない */
	const run = async (
		task: (signal: AbortSignal) => Promise<void>,
		onFailure: (reason: ServerFailure) => void,
	) => {
		const current = new AbortController();
		controller.current = current;
		setRunning(true);
		try {
			await task(current.signal);
		} catch (error) {
			if (current.signal.aborted) return;
			onFailure(error instanceof ServerError ? error.reason : 'server');
		} finally {
			if (controller.current === current) setRunning(false);
		}
	};
	return { running, run, stop: () => controller.current?.abort() };
}

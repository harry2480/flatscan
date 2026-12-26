import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/parts/icon';
import { type CameraChoice, grabFrame, readPixels, useCamera } from '@/components/parts/use-camera';
import { Button } from '@/components/ui/button';
import { getImagingEngine } from '@/imaging/engine';
import { createSteadyDetector, isBlurry } from '@/imaging/steadiness';
import type { Quad } from '@/imaging/types';
import { type Destination, hrefTo, navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import { getCapacity, isAlmostFull } from '@/storage/capacity';
import { updateProject } from '@/storage/library';
import type { CaptureMode } from '@/storage/types';
import { intake, type IntakeResult, removeShot } from '@/stores/intake';
import { saving } from '@/stores/save-failure';
import { useToast } from '@/stores/toast';
import { FailureLayout, LinkButton } from './failure-screen';

const TIMERS = [0, 3, 10];
const MODES: { value: CaptureMode; label: string }[] = [
	{ value: 'document', label: '書類' },
	{ value: 'book', label: '書籍' },
	{ value: 'spread', label: '見開き' },
];
const DETECT_INTERVAL_MS = 300;
const DETECT_MAX_SIDE = 480;
const BLUR_CHECK_MAX_SIDE = 640;

const toJpeg = (canvas: HTMLCanvasElement) =>
	new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));

/** 一度知らせたら、同じ起動の間は撮影を止めない */
let warnedAboutCapacity = false;

async function warnIfAlmostFull(): Promise<void> {
	if (warnedAboutCapacity) return;
	const capacity = await getCapacity();
	if (!capacity || !isAlmostFull(capacity)) return;
	warnedAboutCapacity = true;
	navigate(hrefTo.plain('full'));
}

function CameraDenied({ to, onRetry }: { to: Destination; onRetry: () => void }) {
	return (
		<main className="mx-auto flex h-full w-full max-w-[640px] flex-col">
			<div className="flex-none p-3">
				<Button asChild variant="ghost">
					<a aria-label="閉じる" href={to.bookId ? hrefTo.book(to.bookId) : hrefTo.home()}>
						<Icon name="close" />
					</a>
				</Button>
			</div>
			<div className="flex flex-1 flex-col justify-center gap-4 px-7">
				<Icon name="camera" className="size-10" />
				<h1 className="text-xl font-bold">カメラを使えません</h1>
				<p className="text-[15px] leading-[1.8] text-muted-foreground">
					ブラウザの設定で、このサイトのカメラ使用を「許可」にしてください。撮影済みの写真があれば、取り込んで続けられます。
				</p>
			</div>
			<div className="flex flex-none flex-col gap-2 px-5 pt-3 pb-7">
				<Button size="lg" variant="outline" onClick={onRetry}>
					もう一度試す
				</Button>
				<Button asChild size="lg">
					<a href={hrefTo.import(to)}>
						<Icon name="photo" />
						写真から取り込む
					</a>
				</Button>
			</div>
		</main>
	);
}

export function CaptureScreen({ to }: { to: Destination }) {
	const [choice, setChoice] = useState<CameraChoice>('environment');
	const { video, ...camera } = useCamera(choice);
	const [timer, setTimer] = useState(0);
	const [auto, setAuto] = useState(true);
	const [mode, setMode] = useState<CaptureMode>('book');
	const [shots, setShots] = useState<IntakeResult[]>([]);
	const [corners, setCorners] = useState<Quad | null>(null);
	const [frameSize, setFrameSize] = useState({ width: 3, height: 4 });
	const [blurry, setBlurry] = useState(false);
	const [countdown, setCountdown] = useState<number | null>(null);
	const [detector] = useState(createSteadyDetector);
	const shooting = useRef(false);
	const showToast = useToast((state) => state.show);

	useEffect(() => void warnIfAlmostFull(), []);

	const last = shots.at(-1);
	const bookId = last?.bookId ?? to.bookId;

	const shoot = useCallback(async () => {
		if (shooting.current || !video.current?.videoWidth) return;
		shooting.current = true;
		detector.markTaken();
		try {
			const canvas = grabFrame(video.current);
			const small = readPixels(grabFrame(video.current, BLUR_CHECK_MAX_SIDE));
			const blob = await toJpeg(canvas);
			canvas.width = 0;
			if (!blob) return;
			setBlurry(small !== null && isBlurry(small));
			const destination: Destination = last
				? { bookId: last.bookId, after: to.after || to.replace ? last.pageIds.at(-1) : undefined }
				: to;
			const image = { blob, name: `撮影 ${new Date().toLocaleString('ja-JP')}` };
			const result = await saving(async () => {
				const saved = await intake([image], destination, mode);
				setShots((current) => [...current, saved]);
				return saved;
			});
			if (result && to.replace && !last) {
				showToast('撮り直したページに差し替えました', {
					undo: () => updateProject(result.bookId, { pageIds: result.before }),
				});
				navigate(hrefTo.book(result.bookId), { replace: true });
				return;
			}
			void warnIfAlmostFull();
		} finally {
			shooting.current = false;
		}
	}, [detector, last, mode, showToast, to, video]);

	// 枠の検出と自動撮影。前の検出が終わるまで次を始めない
	useEffect(() => {
		if (camera.state !== 'ready') return;
		let busy = false;
		let active = true;
		const interval = setInterval(async () => {
			if (busy || shooting.current || !video.current?.videoWidth) return;
			busy = true;
			try {
				const { videoWidth: width, videoHeight: height } = video.current;
				setFrameSize((size) =>
					size.width === width && size.height === height ? size : { width, height },
				);
				const frame = readPixels(grabFrame(video.current, DETECT_MAX_SIDE));
				if (!frame) return;
				const found = await getImagingEngine()
					.detectFrame(frame)
					.catch(() => null);
				if (!active) return;
				setCorners(found);
				const steady = detector.update(frame, found !== null, performance.now());
				if (steady && auto && countdown === null) await shoot();
			} finally {
				busy = false;
			}
		}, DETECT_INTERVAL_MS);
		return () => {
			active = false;
			clearInterval(interval);
		};
	}, [auto, camera.state, countdown, detector, shoot, video]);

	useEffect(() => {
		if (countdown === null) return;
		const timeout = setTimeout(() => {
			setCountdown(countdown > 1 ? countdown - 1 : null);
			if (countdown <= 1) void shoot();
		}, 1000);
		return () => clearTimeout(timeout);
	}, [countdown, shoot]);

	const retake = async () => {
		if (!last) return;
		await saving(() => removeShot(last));
		setShots(shots.slice(0, -1));
		setBlurry(false);
	};

	if (camera.state === 'denied') return <CameraDenied to={to} onRetry={camera.retry} />;
	if (camera.state === 'missing') {
		return (
			<FailureLayout
				title="カメラが見つかりません"
				description="この端末では撮影を使えません。写真を取り込んで続けてください。"
				assurance="保存した本はそのまま使えます。"
			>
				<LinkButton href={hrefTo.home()}>本棚へ戻る</LinkButton>
				<LinkButton href={hrefTo.import(to)} primary>
					写真を取り込む
				</LinkButton>
			</FailureLayout>
		);
	}

	const message =
		camera.state === 'starting'
			? 'カメラを準備しています'
			: countdown !== null
				? `${countdown}秒後に撮ります`
				: blurry
					? 'ぶれています。端末を止めて撮り直してください'
					: auto
						? 'ページが止まると自動で撮ります'
						: '丸いボタンで撮ります';
	const chip = 'border border-[#666] text-[13px] text-white hover:bg-white/10';
	const leaveHref = bookId ? hrefTo.book(bookId) : hrefTo.home(to.folderId);

	return (
		<div className="flex h-full flex-col bg-camera text-white">
			<header className="flex flex-none items-center justify-between gap-1.5 p-3">
				<h1 className="sr-only">撮影</h1>
				<Button asChild variant="ghost" className="text-white hover:bg-white/10">
					<a aria-label="撮影をやめる" href={leaveHref}>
						<Icon name="close" />
					</a>
				</Button>
				<div className="flex gap-1.5">
					<select
						aria-label="カメラ"
						value={typeof choice === 'string' ? choice : choice.deviceId}
						onChange={({ target: { value } }) =>
							setChoice(value === 'environment' || value === 'user' ? value : { deviceId: value })
						}
						className={cn(
							chip,
							'min-h-11 max-w-[104px] truncate rounded-full bg-camera px-3 font-bold',
						)}
					>
						<option value="environment">背面</option>
						<option value="user">前面</option>
						{camera.devices.map(({ id, label }) => (
							<option key={id} value={id}>
								{label}
							</option>
						))}
					</select>
					<Button
						variant="ghost"
						className={chip}
						onClick={() => setTimer(TIMERS[(TIMERS.indexOf(timer) + 1) % TIMERS.length])}
					>
						タイマー {timer === 0 ? '切' : `${timer}秒`}
					</Button>
					<Button variant="ghost" className={chip} onClick={() => setAuto(!auto)}>
						自動 {auto ? '入' : '切'}
					</Button>
				</div>
			</header>
			<main className="flex min-h-0 flex-1 flex-col items-center gap-4">
				<div className="flex min-h-0 w-full flex-1 items-center justify-center [container-type:size]">
					<div
						className="relative"
						style={{
							aspectRatio: `${frameSize.width} / ${frameSize.height}`,
							width: `min(100cqw, ${(100 * frameSize.width) / frameSize.height}cqh)`,
						}}
					>
						<video
							ref={video}
							muted
							playsInline
							aria-label="カメラの映像"
							className="size-full object-contain"
						/>
						{corners && (
							<svg
								viewBox="0 0 100 100"
								preserveAspectRatio="none"
								aria-hidden="true"
								className="absolute inset-0 size-full"
							>
								<polygon
									points={corners.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
									className="fill-none stroke-camera-frame"
									strokeWidth="3"
									vectorEffect="non-scaling-stroke"
								/>
							</svg>
						)}
					</div>
				</div>
				<p role="status" className="flex-none px-5 text-center text-sm">
					{message}
				</p>
			</main>
			<div className="flex min-h-11 flex-none justify-center">
				{last && (
					<Button
						variant="ghost"
						className="text-[13px] text-white underline hover:bg-white/10"
						onClick={() => void retake()}
					>
						直前の1枚を撮り直す
					</Button>
				)}
			</div>
			<div role="group" aria-label="撮るもの" className="flex flex-none justify-center gap-1 p-1.5">
				{MODES.map(({ value, label }) => (
					<button
						key={value}
						type="button"
						aria-pressed={mode === value}
						onClick={() => setMode(value)}
						className={cn(
							'min-h-11 rounded-[10px] px-4 text-sm font-bold',
							mode === value && 'bg-[#48484a]',
						)}
					>
						{label}
					</button>
				))}
			</div>
			<div className="grid flex-none grid-cols-3 items-center justify-items-center px-3 pt-2 pb-6">
				<span className="text-sm">{shots.length}枚</span>
				<button
					type="button"
					aria-label="撮影する"
					disabled={camera.state !== 'ready' || countdown !== null}
					onClick={() => (timer === 0 ? void shoot() : setCountdown(timer))}
					className="size-[74px] rounded-full border-[5px] border-[#777] bg-white disabled:opacity-50"
				/>
				<Button asChild variant="outline">
					<a href={leaveHref}>確認へ</a>
				</Button>
			</div>
		</div>
	);
}

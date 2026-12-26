import { useEffect, useRef, useState } from 'react';

export type CameraState = 'starting' | 'ready' | 'denied' | 'missing';

/** https でないページなどでは mediaDevices 自体がない */
const hasCameraApi = () => 'mediaDevices' in navigator;

/** 向きで選ぶか、つながっているカメラの 1 つを選ぶ */
export type CameraChoice = 'environment' | 'user' | { deviceId: string };

/** 画面を開いている間だけカメラを使う */
export function useCamera(choice: CameraChoice) {
	const facing = typeof choice === 'string' ? choice : undefined;
	const deviceId = typeof choice === 'string' ? undefined : choice.deviceId;
	const video = useRef<HTMLVideoElement>(null);
	const [state, setState] = useState<CameraState>(() => (hasCameraApi() ? 'starting' : 'missing'));
	const [attempt, setAttempt] = useState(0);
	const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);

	useEffect(() => {
		if (!hasCameraApi()) return;
		let stream: MediaStream | null = null;
		let active = true;
		const release = () => stream?.getTracks().forEach((track) => track.stop());
		const open = async () => {
			try {
				stream = await navigator.mediaDevices.getUserMedia({
					audio: false,
					video: {
						...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } }),
						width: { ideal: 3840 },
						height: { ideal: 2160 },
					},
				});
				if (!active || !video.current) {
					release();
					return;
				}
				video.current.srcObject = stream;
				await video.current.play();
				if (!active) return;
				setState('ready');
				// カメラの名前は、使う許可が出た後にだけ取得できる
				const found = await navigator.mediaDevices.enumerateDevices();
				if (!active) return;
				setDevices(
					found
						.filter((device) => device.kind === 'videoinput' && device.deviceId)
						.map((device, i) => ({
							id: device.deviceId,
							label: device.label || `カメラ${i + 1}`,
						})),
				);
			} catch (error) {
				release();
				if (!active) return;
				const name = error instanceof Error ? error.name : '';
				setState(
					name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'denied',
				);
			}
		};
		void open();
		return () => {
			active = false;
			release();
		};
	}, [facing, deviceId, attempt]);

	const retry = () => {
		setState('starting');
		setAttempt(attempt + 1);
	};
	return { video, state, retry, devices };
}

/** 映像の今の 1 コマを、長辺 maxSide 以下で写し取る */
export function grabFrame(video: HTMLVideoElement, maxSide = Infinity): HTMLCanvasElement {
	const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(video.videoWidth * scale);
	canvas.height = Math.round(video.videoHeight * scale);
	canvas
		.getContext('2d', { willReadFrequently: scale < 1 })
		?.drawImage(video, 0, 0, canvas.width, canvas.height);
	return canvas;
}

export function readPixels(canvas: HTMLCanvasElement): ImageData | null {
	return (
		canvas
			.getContext('2d', { willReadFrequently: true })
			?.getImageData(0, 0, canvas.width, canvas.height) ?? null
	);
}

import { useEffect, useRef, useState } from 'react';

export type CameraState = 'starting' | 'ready' | 'denied' | 'missing';

/** https でないページなどでは mediaDevices 自体がない */
const hasCameraApi = () => 'mediaDevices' in navigator;

/** 画面を開いている間だけカメラを使う */
export function useCamera(facing: 'environment' | 'user') {
	const video = useRef<HTMLVideoElement>(null);
	const [state, setState] = useState<CameraState>(() => (hasCameraApi() ? 'starting' : 'missing'));
	const [attempt, setAttempt] = useState(0);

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
						facingMode: { ideal: facing },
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
				if (active) setState('ready');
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
	}, [facing, attempt]);

	const retry = () => {
		setState('starting');
		setAttempt(attempt + 1);
	};
	return { video, state, retry };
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

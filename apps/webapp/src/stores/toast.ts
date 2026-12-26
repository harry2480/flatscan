import { create } from 'zustand';

interface ToastState {
	message: string | null;
	undo: (() => Promise<void>) | null;
	show: (message: string, options?: ToastOptions) => void;
	close: () => void;
}

interface ToastOptions {
	undo?: () => Promise<void>;
	/** 元に戻せなくなったときに呼ぶ */
	onExpire?: () => void;
}

const VISIBLE_MS = 10_000;

let timer: ReturnType<typeof setTimeout> | undefined;
let expire: (() => void) | undefined;

export const useToast = create<ToastState>((set, get) => {
	const finish = () => {
		clearTimeout(timer);
		const callback = expire;
		expire = undefined;
		set({ message: null, undo: null });
		callback?.();
	};
	return {
		message: null,
		undo: null,
		show(message, { undo, onExpire } = {}) {
			if (get().message) finish();
			expire = onExpire;
			timer = setTimeout(finish, VISIBLE_MS);
			set({
				message,
				undo: undo
					? async () => {
							expire = undefined;
							finish();
							await undo();
						}
					: null,
			});
		},
		close: finish,
	};
});

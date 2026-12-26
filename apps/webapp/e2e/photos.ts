import type { Page } from '@playwright/test';

export interface PhotoOptions {
	lines: string[];
	/** 左右に並べたページにする */
	spread?: boolean;
}

/** 机に置いた紙を斜めから撮ったような写真を、ブラウザの Canvas で作る */
export async function createPhoto(page: Page, options: PhotoOptions): Promise<Buffer> {
	const base64 = await page.evaluate(async ({ lines, spread }) => {
		const canvas = document.createElement('canvas');
		canvas.width = spread ? 1800 : 1200;
		canvas.height = spread ? 1300 : 1600;
		const context = canvas.getContext('2d');
		if (!context) throw new Error('Canvas を使えません');
		context.fillStyle = '#3a332c';
		context.fillRect(0, 0, canvas.width, canvas.height);

		const sheet = (left: number, width: number, height: number) => {
			context.fillStyle = '#f6f4ee';
			context.fillRect(left, 0, width, height);
			context.fillStyle = '#222';
			context.font = '40px sans-serif';
			lines.forEach((line, i) => context.fillText(line, left + 70, 130 + i * 90));
		};
		context.save();
		context.translate(110, 120);
		context.rotate(0.03);
		if (spread) {
			sheet(0, 780, 1020);
			sheet(780, 780, 1020);
			const shade = context.createLinearGradient(740, 0, 820, 0);
			shade.addColorStop(0, 'rgba(0,0,0,0)');
			shade.addColorStop(0.5, 'rgba(0,0,0,.45)');
			shade.addColorStop(1, 'rgba(0,0,0,0)');
			context.fillStyle = shade;
			context.fillRect(740, 0, 80, 1020);
		} else {
			sheet(0, 960, 1340);
		}
		context.restore();
		return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
	}, options);
	return Buffer.from(base64, 'base64');
}

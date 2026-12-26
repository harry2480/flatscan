import {
	type CorrectionParameters,
	type CurveGrid,
	GRID_COLS,
	GRID_ROWS,
	type MaskDot,
	type Point,
	type Quad,
	type Side,
	type SplitParameters,
} from './types';

const lerp = (a: Point, b: Point, t: number): Point => ({
	x: a.x + (b.x - a.x) * t,
	y: a.y + (b.y - a.y) * t,
});

/** 4 点を左上・右上・右下・左下の順に並べる */
export function orderQuad(points: Point[]): Quad {
	const center = {
		x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
		y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
	};
	// 画面座標は y が下向きなので、角度の昇順が左上からの時計回りになる
	const sorted = [...points].sort(
		(a, b) =>
			Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x),
	);
	const start = sorted.reduce(
		(best, p, i) => (p.x + p.y < sorted[best].x + sorted[best].y ? i : best),
		0,
	);
	return [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]) as Quad;
}

/** 見開きの片側にあたる四角形 */
export function splitQuad(quad: Quad, split: SplitParameters | null): Quad {
	if (!split) return quad;
	const top = lerp(quad[0], quad[1], split.ratio);
	const bottom = lerp(quad[3], quad[2], split.ratio);
	return split.side === 'left' ? [quad[0], top, bottom, quad[3]] : [top, quad[1], quad[2], bottom];
}

/** 画像の端に接している辺。ページが写り切っていない疑いがある */
export function cutSides(quad: Quad, margin = 0.008): Side[] {
	const [tl, tr, br, bl] = quad;
	const sides: Side[] = [];
	if (tl.x <= margin && bl.x <= margin) sides.push('left');
	if (tr.x >= 1 - margin && br.x >= 1 - margin) sides.push('right');
	if (tl.y <= margin && tr.y <= margin) sides.push('top');
	if (bl.y >= 1 - margin && br.y >= 1 - margin) sides.push('bottom');
	return sides;
}

/** 四角形がへこんだり交差したりしていないか */
export function isConvexQuad(quad: Quad): boolean {
	return quad.every((p, i) => {
		const q = quad[(i + 1) % 4];
		const r = quad[(i + 2) % 4];
		return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 0.0005;
	});
}

/** 回転後の画面上の位置を、回転前の画像の位置に直す */
export function unrotatePoint(p: Point, rotation: CorrectionParameters['rotation']): Point {
	switch (rotation) {
		case 90:
			return { x: p.y, y: 1 - p.x };
		case 180:
			return { x: 1 - p.x, y: 1 - p.y };
		case 270:
			return { x: 1 - p.y, y: p.x };
		default:
			return p;
	}
}

/** 回転前の画像の位置を、回転後の画面上の位置に直す */
export function rotatePoint(p: Point, rotation: CorrectionParameters['rotation']): Point {
	return unrotatePoint(p, ((360 - rotation) % 360) as CorrectionParameters['rotation']);
}

/** 円の集まりを囲む範囲（割合）。aspect は回転前の幅 ÷ 高さ */
export function maskBounds(dots: MaskDot[], aspect: number) {
	const left = Math.max(0, Math.min(...dots.map((d) => d.x - d.r)));
	const right = Math.min(1, Math.max(...dots.map((d) => d.x + d.r)));
	const top = Math.max(0, Math.min(...dots.map((d) => d.y - d.r * aspect)));
	const bottom = Math.min(1, Math.max(...dots.map((d) => d.y + d.r * aspect)));
	return { left, top, right, bottom };
}

/** 縁に写り込んだ机を除くため、四隅を内側へ寄せる。画像の端に接している辺は動かさない */
export function insetQuad(quad: Quad, by: { x: number; y: number }): Quad {
	const toward = (value: number, amount: number, sign: number) =>
		value < amount || value > 1 - amount ? value : value + amount * sign;
	return quad.map((p, i) => ({
		x: toward(p.x, by.x, i === 0 || i === 3 ? 1 : -1),
		y: toward(p.y, by.y, i < 2 ? 1 : -1),
	})) as Quad;
}

/** 格子が紙面を大きく欠かさず、折り返しもないか。検証前の暫定値 */
const GRID_MIN_COVER = 0.75;

export function isUsableGrid(grid: CurveGrid): boolean {
	const count = GRID_COLS * GRID_ROWS;
	if (grid.length !== count * 2 || !grid.every(Number.isFinite)) return false;
	const x = (row: number, col: number) => grid[row * GRID_COLS + col];
	const y = (row: number, col: number) => grid[count + row * GRID_COLS + col];
	for (let row = 0; row < GRID_ROWS; row++) {
		if (x(row, GRID_COLS - 1) - x(row, 0) < GRID_MIN_COVER) return false;
		for (let col = 1; col < GRID_COLS; col++) if (x(row, col) <= x(row, col - 1)) return false;
	}
	for (let col = 0; col < GRID_COLS; col++) {
		if (y(GRID_ROWS - 1, col) - y(0, col) < GRID_MIN_COVER) return false;
		for (let row = 1; row < GRID_ROWS; row++) if (y(row, col) <= y(row - 1, col)) return false;
	}
	return true;
}

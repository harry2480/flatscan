// AI モデルを取得し、内容を照合して置く。使い方: node scripts/fetch-models.mjs [webapp|server]
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const FOLDERS = { webapp: 'apps/webapp/public/models', server: 'apps/server/models' };

const target = process.argv[2] ?? 'webapp';
const folder = FOLDERS[target];
if (!folder) throw new Error(`webapp か server を指定してください: ${target}`);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const models = JSON.parse(await readFile(join(root, 'scripts/models.json'), 'utf8'));
await mkdir(join(root, folder), { recursive: true });

for (const model of models.filter((m) => m.targets.includes(target))) {
	const path = join(root, folder, model.name);
	const current = await readFile(path).catch(() => null);
	if (current && sha256(current) === model.sha256) continue;

	console.log(`${model.name}（${model.purpose}、${model.license}）を取得しています`);
	const response = await fetch(model.url);
	if (!response.ok) throw new Error(`${model.name} を取得できません: HTTP ${response.status}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	if (sha256(bytes) !== model.sha256) throw new Error(`${model.name} の内容が想定と違います`);
	// 途中で止まっても壊れたファイルを残さない
	await writeFile(`${path}.part`, bytes);
	await rename(`${path}.part`, path);
}

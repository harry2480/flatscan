import { expect, it } from 'vitest';
import { tidyLine } from './ocr-text';

it('和文の間の空白だけを取り、英単語の間は残す', () => {
	expect(tidyLine('窓 の 性 能 と Low-E glass の 話 。\n')).toBe('窓の性能と Low-E glass の話。');
});

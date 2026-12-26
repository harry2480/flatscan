const CJK = '\\u3000-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef';
const SPACE_BETWEEN_CJK = new RegExp(`(?<=[${CJK}])[ \\t]+(?=[${CJK}])`, 'g');

/** Tesseract は和文の 1 文字ごとに空白を入れるため取り除く。英単語の間は残す */
export function tidyLine(text: string): string {
	return text.replace(SPACE_BETWEEN_CJK, '').trim();
}

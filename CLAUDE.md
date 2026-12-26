# FlatScan Web

書籍・書類・ノートをスマートフォンや PC のブラウザで撮影し、補正・OCR・PDF 化する**個人専用**のドキュメントスキャナー。

要件・技術選定・品質評価の基準は [docs/要件定義.md](docs/要件定義.md)。このファイルはその要点と作業ルールをまとめたもので、食い違う場合は要件定義を優先する。

## コマンド

```sh
pnpm dev               # 開発サーバー起動
pnpm verify            # lint → prisma generate → typecheck → unit test → depcruise
pnpm test:unit         # Unit テスト
pnpm test:integration  # Integration テスト（要 DATABASE_URL, INTEGRATION_TEST=true）
pnpm lint:fix          # 自動フォーマット
pnpm knip              # 未使用コード検出
scripts/loop-once.sh   # Loopを1回だけ実行
scripts/loop.sh        # 最大5回までLoopを反復（LOOP_MAX_ITERATIONSで調整）
```

コード変更後は必ず `pnpm verify` を実行し、全パスを確認する。

Loopを使う場合は [docs/loop-engineering.md](docs/loop-engineering.md) の初期設定、Issue信頼境界、auto-merge条件に従う。Loop関連コマンドは `.claude/commands/loop-*.md` に定義する。

## 出力言語

- ユーザーへの応答・説明・質問・作業報告はすべて日本語で書く
- コードコメント、コミットメッセージ、PR タイトル・本文、Issue、ドキュメントも日本語で書く
- コード識別子（変数名・関数名・ファイル名）、コマンド、ライブラリ名、エラーメッセージの引用は原文のまま残す
- Conventional Commits のプレフィックス（`feat:` `fix:` など）は英語のまま、説明部分を日本語にする
- アプリの UI とエラー表示も日本語にする

## 現状と要件の差（着手前に必ず確認）

**`apps/webapp/` はスターターテンプレートのままで、FlatScan の機能はまだ実装されていない。** 要件で確定した構成とは次の点が異なる。

| 領域 | 現在のコード | 要件 |
|---|---|---|
| アプリ基盤 | Next.js 15 App Router | React + Vite の PWA |
| データ保存 | Prisma + PostgreSQL / Supabase | IndexedDB + Dexie.js（永続 DB は不採用） |
| サーバー | Server Actions / loaders | Python + FastAPI（AI 処理のみ、任意利用） |
| lint / format | Biome 2 | ESLint / Prettier |

- FlatScan の機能を Next.js / Prisma / Supabase 前提で新規実装しない
- 基盤の移行、テンプレートの削除、lint ツールの変更は、単独の作業としてユーザーに確認してから行う
- jokes 機能はテンプレートのサンプル。参考にはしてよいが、拡張しない
- `docs/` の要件定義以外の設計文書と `.claude/skills/`（`add-feature` `add-page` `db-table` など）もテンプレート前提。要件と矛盾する部分には従わない
- 移行で構成やコマンドが変わったら、このファイルも同じ PR で更新する

## 絶対に守ること

要件が競合したら、次の順で優先する。

1. 元画像・保存データの保護
2. 文書内容の正確性
3. プライバシー・セキュリティ
4. 基本スキャン機能の継続性
5. 画像補正品質
6. 操作性
7. 処理速度
8. 追加機能

### 元画像とデータ

- 元画像は上書きも破棄もしない。補正はパラメータと別画像で持つ非破壊編集とし、いつでも取り消せるようにする
- 処理の失敗・中止時も、元画像と保存済みデータを維持する。一括処理では成功したページを残す
- 保存データには `schemaVersion` を付け、形式を変えるときは移行処理を用意する
- 部分的な書き込み失敗でデータを壊さない。保存失敗と容量不足は利用者に警告する

### プライバシー

- 初期設定はローカルモード。ローカルモードでは画像を外部へ送信しない
- **サーバーへの自動フォールバックは禁止。** ローカル処理に失敗したら利用者に選んでもらう
- サーバーへの送信は利用者の明示操作があるときだけ行い、処理に必要な画像に限る
- サーバー側で画像・OCR 内容を永続保存しない。一時データは成功・エラー・タイムアウトのいずれでも削除する
- 画像・OCR 内容をログに出さない
- サーバー API にはアクセス制御を設ける

### 文書内容の正確性

- 指で隠れた文字の修復結果を、原文として扱わない。文字領域の修復は警告し、比較して採用・破棄できるようにする
- 画像を再補正したら、OCR 結果の再確認を求める

## 技術スタック（要件で確定）

- **フロントエンド**: TypeScript / React / Vite / Tailwind CSS / shadcn/ui / Zustand / vite-plugin-pwa
- **画像処理**: OpenCV.js（輪郭検出・台形補正・回転・画質補正）
- **ローカル AI**: ONNX Runtime Web（WebGPU → WebAssembly の順に試し、どちらも不可ならサーバー処理を提案）
- **保存**: IndexedDB + Dexie.js
- **出力**: pdf-lib / Canvas API / JSZip
- **サーバー AI（任意利用）**: Python / FastAPI / PyTorch / Docker
- **テスト**: Vitest / React Testing Library / Playwright / pytest

次は**未確定**。検証（要件定義 11章の TV-001〜012）なしに決め打ちしない。

- 曲面補正（候補: UVDoc / DocTr）、指検出、指除去（候補: LaMa 系）の AI モデル
- 縦書き OCR エンジン（OCR の第一候補: ローカルは Tesseract.js、サーバーは PaddleOCR 系）
- 検索可能 PDF の最終生成方式、OPFS の採用範囲
- 品質の合格閾値、性能試験の基準端末、サーバー一時データの運用方式

AI モデルを採用する前に、コード・重み・依存物のライセンスを確認する。

## 設計ルール

- UI・UI 状態と画像処理を分離し、画像処理は機能単位で分ける
- 各画像処理は共通インターフェースを持ち、ローカル AI とサーバー AI を切り替えられるようにする。モデルを交換してもページ管理や画面に影響を広げない
- 長時間処理は UI スレッドをブロックせず、進捗表示と中止を必ず用意する
- メモリ不足を避けるため、ページ単位で処理し、使い終わったメモリを解放する
- スマートフォンのタッチ操作を優先し、PC のマウス・キーボードにも対応する
- エラー時は原因を表示し、再試行・中止・代替手段を示す。個別の対応は要件定義 6章（EX-001〜020）に従う
- 非対応のブラウザ機能は、理由か代替手段を表示する
- AI 処理が失敗しても、通常のスキャンと PDF 出力は使えるようにする

## 開発の進め方

次の順に進める。

1. **基本スキャナー**: プロジェクト管理、撮影・取り込み、ページ検出、台形補正、PDF 出力、ブラウザ内保存
2. **書籍・OCR**: 見開き分割、画質補正、日本語・縦書き OCR、検索可能 PDF、一括管理、バックアップ・復元
3. **高度な AI**: 曲面補正、指検出・除去、ローカル / サーバー AI の切り替え
4. **品質保証**: 性能、ブラウザ互換性、オフライン動作、例外処理、受け入れ試験

- 優先度 M（v1.0 必須）を S（推奨）・F（将来対応）より先に実装する
- 要件を変えるときは、対象 ID・理由・影響範囲・受け入れ基準への影響を要件定義に記録する
- 測定条件が決まっていない品質項目を合格と判定しない

次は v1.0 の対象外。提案も実装もしない。

- ユーザー登録・ログイン、複数ユーザー、共同編集
- クラウド同期・クラウドバックアップ
- 課金・広告
- 自動翻訳・自動要約、電子署名

## 既存コードを触るときのルール

移行が済むまで、`apps/webapp/src/backend/` の変更は現在の DDD 4層構造に従う（`pnpm depcruise` が検証する）。

```
依存方向: presentation → application → domain ← infrastructure
```

- ファイル命名は kebab-case + レイヤーサフィックス（`.model.ts` `.usecase.ts` `.gateway.ts` など）
- UseCase と Domain Service はクラスベース + コンストラクタ DI
- Domain 層のエラーは `Result<T, E>` 型で返す。Application / Infrastructure は throw
- 外部 API の Gateway には Stub 実装を用意する
- `index.ts` バレルエクスポート禁止
- テストは `test/unit/` と `test/integration/` に、ソース構造を mirror して置く

詳細は [docs/アーキテクチャ.md](docs/アーキテクチャ.md) と [docs/品質チェック・テスト規約.md](docs/品質チェック・テスト規約.md)。

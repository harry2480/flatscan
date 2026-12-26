# FlatScan Web

書籍・書類・ノートをスマートフォンや PC のブラウザで撮影し、補正・OCR・PDF 化する個人専用のドキュメントスキャナーです。

画像とデータはブラウザ内に保存し、クラウドへの保存や同期は行いません。

> 撮影・取り込み、補正、OCR、PDF などの出力、バックアップがブラウザ内だけで動きます。サーバー処理と自動の曲面補正は未実装で、指の検出・除去は暫定的な処理です。実機カメラ・Safari・Firefox では未確認です。

## はじめかた

Node.js 22 以上と pnpm が必要です。

```bash
pnpm install
pnpm dev
```

表示された URL（通常は http://localhost:5173 ）を開きます。

## コマンド

| コマンド | 内容 |
|---|---|
| `pnpm dev` | 開発サーバー起動 |
| `pnpm build` / `pnpm preview` | 本番ビルド / ビルド結果の確認 |
| `pnpm verify` | lint → 型検査 → 単体テスト → 依存方向チェック |
| `pnpm test:e2e` | E2E テスト（先に `pnpm build` が必要） |
| `pnpm lint:fix` | 自動修正・整形 |
| `pnpm knip` | 未使用コード検出 |
| `pnpm merge [PR]` | PR のマージとブランチ削除 |

E2E テストを初めて実行するときは、`pnpm --filter webapp exec playwright install chromium` でブラウザを入れてください。

## 技術スタック

React / TypeScript / Vite / Tailwind CSS / shadcn/ui / vite-plugin-pwa / Zustand

画像処理は OpenCV.js、OCR は Tesseract.js、保存は Dexie.js、出力は pdf-lib と JSZip を使います。

## ドキュメント

- [要件定義](docs/要件定義.md) — 要件・技術選定・品質評価の基準
- [アーキテクチャ](docs/アーキテクチャ.md) — ディレクトリ構成と依存ルール
- [品質チェック・テスト規約](docs/品質チェック・テスト規約.md)
- [Loop Engineering](docs/loop-engineering.md) — Issue から PR までを反復する任意の運用

# FlatScan Web

書籍・書類・ノートをスマートフォンや PC のブラウザで撮影し、補正・OCR・PDF 化する個人専用のドキュメントスキャナーです。

画像とデータはブラウザ内に保存し、クラウドへの保存や同期は行いません。

> 現在はアプリの土台だけがある状態で、スキャン機能は未実装です。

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

React / TypeScript / Vite / Tailwind CSS / shadcn/ui / vite-plugin-pwa

画像処理（OpenCV.js）、状態管理（Zustand）、保存（Dexie.js）、AI、PDF 生成などのライブラリは、該当する機能の実装時に追加します。

## ドキュメント

- [要件定義](docs/要件定義.md) — 要件・技術選定・品質評価の基準
- [アーキテクチャ](docs/アーキテクチャ.md) — ディレクトリ構成と依存ルール
- [品質チェック・テスト規約](docs/品質チェック・テスト規約.md)
- [Loop Engineering](docs/loop-engineering.md) — Issue から PR までを反復する任意の運用

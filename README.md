# FlatScan Web

書籍・書類・ノートをスマートフォンや PC のブラウザで撮影し、補正・OCR・PDF 化する個人用のドキュメントスキャナーです。使う人がそれぞれ自分の環境で動かします。

画像とデータはブラウザ内に保存し、クラウドへの保存や同期は行いません。そのため、スマートフォンで撮った本を PC で見るには、今はバックアップファイルで移す必要があります。

自分の Mac や Windows PC に保存し、スマートフォンと PC で同じ本を見られる機能を予定しています（未実装）。インターネットには公開せず、Tailscale でつないだ自分の端末だけが使える形にします。詳しくは[要件定義](docs/要件定義.md)の 2.4 にあります。

> 撮影・取り込み、補正、OCR、PDF などの出力、バックアップがブラウザ内だけで動きます。曲面補正などの AI は合成画像でしか確かめておらず、実機カメラ・Safari・Firefox では未確認です。

## はじめかた

Node.js 22 以上と pnpm が必要です。

```bash
pnpm install
pnpm models webapp
pnpm dev
```

`pnpm models webapp` は、曲面補正の AI モデル（約 32MB）を Hugging Face から取得します。初回だけ必要で、なくても曲面補正以外は動きます。

表示された URL（通常は http://localhost:5173 ）を開きます。

## コマンド

| コマンド | 内容 |
|---|---|
| `pnpm models [webapp\|server]` | AI モデルの取得と照合 |
| `pnpm dev` | 開発サーバー起動 |
| `pnpm build` / `pnpm preview` | 本番ビルド / ビルド結果の確認 |
| `pnpm verify` | lint → 型検査 → 単体テスト → 依存方向チェック |
| `pnpm test:e2e` | E2E テスト（先に `pnpm build` が必要） |
| `pnpm test:server` | AI サーバーの検査とテスト（uv が必要） |
| `pnpm lint:fix` | 自動修正・整形 |
| `pnpm knip` | 未使用コード検出 |
| `pnpm merge [PR]` | PR のマージとブランチ削除 |

E2E テストを初めて実行するときは、`pnpm --filter webapp exec playwright install chromium` でブラウザを入れてください。

## 技術スタック

React / TypeScript / Vite / Tailwind CSS / shadcn/ui / vite-plugin-pwa / Zustand

画像処理は OpenCV.js、AI は ONNX Runtime Web、OCR は Tesseract.js、保存は Dexie.js、出力は pdf-lib と JSZip を使います。

## AI サーバー（任意）

曲面補正・指の除去・OCR を、自分で用意したサーバーでも処理できます。設定画面で同意し、処理のボタンを押したときだけ画像を送ります。起動の手順は [apps/server/README.md](apps/server/README.md) にあります。

## ドキュメント

- [要件定義](docs/要件定義.md) — 要件・技術選定・品質評価の基準
- [アーキテクチャ](docs/アーキテクチャ.md) — ディレクトリ構成と依存ルール
- [品質チェック・テスト規約](docs/品質チェック・テスト規約.md)
- [Loop Engineering](docs/loop-engineering.md) — Issue から PR までを反復する任意の運用

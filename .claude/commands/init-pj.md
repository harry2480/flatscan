---
allowed-tools: Bash(*), Read, Glob, Grep
description: 開発環境の初期セットアップ（前提ツールの確認から開発サーバー起動まで）
---

## タスク

前提ツールを確認し、FlatScan Web を手元で動かせる状態にする。未インストールのツールは、ユーザーの了承を得てから入れる。

1. `node --version` が v22.12 以上であることを確認する
2. `pnpm --version` を確認する。なければ `corepack enable` を案内する
3. `pnpm install` を実行する
4. E2E テスト用に `pnpm --filter webapp exec playwright install chromium` を実行する
5. `pnpm verify` が全パスすることを確認する
6. `pnpm dev` を起動し、表示された URL をユーザーに伝える

Loop Engineering を使う場合は `docs/loop-engineering.md` を読み、必要なラベルと GitHub 側の設定を案内する。確認していない設定を、設定済みと報告しない。

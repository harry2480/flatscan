# FlatScan サーバー（任意）

FlatScan Web から、利用者がボタンを押したときだけ使う AI 処理のサーバー。なくても FlatScan Web は使える。

| API | 処理 | モデル |
| --- | --- | --- |
| `GET /v1/status` | 接続とアクセスキーの確認 | — |
| `POST /v1/curve` | 曲面補正の格子 | UVDoc（Apache-2.0） |
| `POST /v1/repair` | 塗った範囲の修復 | LaMa（Apache-2.0） |
| `POST /v1/ocr` | 文字の読み取り | PP-OCRv6 / RapidOCR（Apache-2.0） |

仕様は [openapi.json](openapi.json)。変えたら `uv run python -m flatscan_server.openapi` で書き出し直す。

## 動かす

リポジトリの一番上で、モデル（約 240MB）を取得する。

```sh
node scripts/fetch-models.mjs server
```

`apps/server` で、次の環境変数を付けて起動する。

| 変数 | 内容 |
| --- | --- |
| `FLATSCAN_TOKEN` | アクセスキー。32 文字以上で、`openssl rand -hex 32` などで作る |
| `FLATSCAN_ORIGINS` | 接続を許す FlatScan Web のアドレス。コンマで区切る（例: `http://localhost:5173`） |

```sh
uv run uvicorn --factory flatscan_server.app:main_app --no-access-log
```

FlatScan Web の設定画面で「サーバー」を選び、アドレス（`http://localhost:8000`）とアクセスキーを入れる。別の端末から使うときは HTTPS が必要になる。Docker では `docker build -t flatscan-server .` で作る。

## 画像の扱い

- 画像はメモリの中だけで扱い、ファイルや DB に書かない。応答・エラー・時間切れのどの場合も、処理が終わると捨てる
- 時間切れのときは先に 504 を返す。動いている推論は途中で止められないため、画像はその推論が終わるまでメモリに残る
- 画像と読み取った文字はログに出さない
- アクセスキーと大きさは、画像を読み込む前に確かめる

## テスト

```sh
uv run pytest
uv run ruff check .
```

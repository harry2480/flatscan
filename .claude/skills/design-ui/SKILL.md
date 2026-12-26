---
description: UIコンポーネントを作成・修正する。shadcn/ui + Tailwindでデザインを実装する
---

# UI デザインスキル

ユーザーが「〇〇な画面を作って」「デザインを変えて」と指示したときに適用する。

## 使用するUIスタック

- **shadcn/ui**: `src/components/ui/` に配置
- **Tailwind CSS**: スタイリング
- **Lucide React**: アイコン（`lucide-react` からインポート）

## shadcn/ui コンポーネントの追加

新しい shadcn/ui コンポーネントが必要な場合:

```bash
cd apps/webapp && npx shadcn@latest add {component-name}
```

## コンポーネント配置

| 種類 | 配置先 |
|---|---|
| shadcn/ui 基本コンポーネント | `src/components/ui/` |
| 機能固有コンポーネント | `src/components/{feature}/` |

## ルール

- 画面に画像処理や保存のロジックを書かない
- 長時間かかる処理には進捗表示と中止を用意する
- カスタム CSS は原則不要（Tailwind で解決）
- UI の文言とエラー表示は日本語にする
- スマートフォンのタッチ操作を優先し、PC にも対応する（`md:` ブレークポイント等）

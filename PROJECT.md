# myeditor

最終更新: 2026-12-19

いまの状態だけを書く。今日はじめて読む人が、すぐ分かる量に保つ。決めたことは [knowledge-base.md](knowledge-base.md) に、経緯は [HISTORY.md](HISTORY.md) に書き、ここからは番号で指す。

## 目的

考えることに集中するための、Mac 用の軽いテキストエディター。Markdown とテキストを、Atom に近い書き心地で書く。

十分と言える線は、持ち主がふだんの下書きとメモをここで書くようになり、ほかのエディターに戻らないこと（DEC-001）。

## いまの状態

<!-- 1 項目 1 行、10 行まで。形は「何ができた・何が残っている（DEC-001）」。変わったら行を書き直し、済んだら消す -->

- 要件と作り方を決めた（DEC-001〜015）
- 最初の版を作っている

## まだ決めていないこと

- 画面の見た目（案の中から持ち主が選ぶ。それまでは推奨の案で進める）
- アプリのアイコン（同じ）

## 構成

| 場所 | 役割 |
|---|---|
| [CLAUDE.md](CLAUDE.md) | AI の動き方の決まり |
| [knowledge-base.md](knowledge-base.md) | 決めたこと |
| [HISTORY.md](HISTORY.md) | 起きたことの記録 |
| [notes/](notes/README.md) | 検討中のメモ、調べた結果 |
| [docs/requirements.md](docs/requirements.md) | 要件のまとめ |
| [docs/research/](docs/research/README.md) | 外部の仕様や制約の調査 |
| `app/` | アプリの本体。このフォルダを、そのまま Artifact として発行する |
| `app/src/` | 動きのコード。画面に触らない関数（箇条書き、日付、Slack 用の変換など）と、画面のコードを分けてある |
| `app/vendor/` | 部品（CodeMirror）を 1 ファイルにまとめたもの。手で直さない |
| `test/` | 画面なしで確かめられる部分の試験 |
| `scripts/` | 部品をまとめ直すスクリプト |

## 関連する場所

- リポジトリ: https://github.com/sunouchi/myeditor
- タスク: Linear（持ち主の手元にある。公開していない）

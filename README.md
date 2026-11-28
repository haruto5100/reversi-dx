# リバーシDX（Reversi DX）

特殊石の連鎖 × MP タクティクスのリバーシ風ボードゲーム。外部アセットなし（CSS 描画 + Web Audio 合成音）。仕様は [SPEC.md](SPEC.md)。

## コマンド

| コマンド | 内容 |
| --- | --- |
| `npm install` | 依存関係のインストール |
| `npm run dev` | 開発サーバー（http://localhost:5173） |
| `npm test` | 単体テスト（vitest） |
| `npm run build` | 型チェック（core 層は DOM 型なし）＋ `dist/` へバンドル |
| `npm run preview` | `dist/` の確認用サーバー |
| `npm run package` | ビルドして `release/reversi-dx-<version>.zip` を作成（itch.io アップロード用） |
| `npm run balance -- 200` | AI 同士の対局シミュレーションでバランス指標を表示（引数は 1 組あたりの対局数） |

## 公開手順（itch.io）

1. `npm run package` を実行する。
2. itch.io で新規プロジェクトを作成し、Kind of project を **HTML** にする。
3. `release/reversi-dx-<version>.zip` をアップロードし、「This file will be played in the browser」にチェックを入れる。
4. Embed options で Viewport を 1280×800 程度にし、**Mobile friendly** と **Fullscreen button** を有効にする。

アセットは相対パス（`base: './'`）で参照しているため、任意のサブパスや静的ホスティング（GitHub Pages 等）にも `dist/` をそのまま置ける。

## ディレクトリ構成

```
src/
  config/constants.ts   バランス調整用の定数（ここだけ触れば調整できる）
  core/                 ルール本体（DOM 非依存・純粋関数・イミュータブル）
  ai/ai.ts              CPU（Easy / Normal）
  storage/storage.ts    StorageAdapter（localStorage / メモリ）とハイスコア
  audio/sound.ts        Web Audio 効果音
  ui/                   盤面・HUD・画面制御・CSS
scripts/
  balance.ts            バランス検証シミュレータ
  package.mjs           itch.io 用 zip 作成
tests/                  vitest
```

## バランス調整

`src/config/constants.ts` を編集し、`npm run balance` で指標の変化を確認する。主な指標:

- **勝率（先手/後手）**: 先手有利・後手有利の偏り
- **終局時の残りMP / 使用可能だった手番率**: MP 予算（開始時 10・増えない）が使い切られているか、余りすぎていないか
- **タクティクス使用/局**: 4 種（起爆・強化・解除・手札交換）がそれぞれどれだけ使われているか
- **積極使用(黒) vs Normal**: タクティクスを使い倒すプレイヤーがどれだけ有利か
- **爆発数・最大連鎖**: ボム石の荒れ具合
- **スコア分布**: スコアアタックの目安

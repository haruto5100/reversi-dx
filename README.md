# リバーシDX（Reversi DX）

特殊石の連鎖 × MP タクティクスのリバーシ風ボードゲーム（通常のリバーシとしても遊べる）。モードは CPU 対戦（RTA を含む）と二人対戦。外部アセットなし（CSS 描画 + Web Audio 合成音）。仕様は [SPEC.md](SPEC.md)。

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
| `npm run balance -- 30 hard` | CPU Hard の強さ（Normal との先後入れ替え対戦など）と思考時間を確認 |

## 公開（GitHub Pages）

`main` に push すると、GitHub Actions（`.github/workflows/deploy.yml`）がテスト・ビルドして自動で公開します。

- 公開URL: https://haruto5100.github.io/reversi-dx/
- 初回だけ、リポジトリの **Settings → Pages → Build and deployment → Source** を「**GitHub Actions**」にしてください。
- 進行状況や失敗は、リポジトリの **Actions** タブで確認できます（テストかビルドが失敗した場合は公開されません）。

## 公開手順（itch.io）

1. `npm run package` を実行する。
2. itch.io で新規プロジェクトを作成し、Kind of project を **HTML** にする。
3. `release/reversi-dx-<version>.zip` をアップロードし、「This file will be played in the browser」にチェックを入れる。
4. Embed options で Viewport を 1280×800 程度にし、**Mobile friendly** と **Fullscreen button** を有効にする。

アセットは相対パス（`base: './'`）で参照しているため、任意のサブパスや静的ホスティング（GitHub Pages 等）にも `dist/` をそのまま置ける。

## タイトル画面の背景画像

画面の向きで 2 枚を切り替えて、全画面（`cover`）で表示します。未配置のときは暗いグラデーションで代用されます。

| ファイル | 使われる画面 | 目安のサイズ |
| --- | --- | --- |
| `public/title-bg-landscape.jpg` | 横長（PC・スマホ横持ち） | 16:9、1920×1080 以上 |
| `public/title-bg-portrait.jpg` | 縦長（スマホ縦持ちなど、幅 ≦ 高さ） | 9:16〜1:2、1080×1920 以上 |

- 上部に大きなタイトル、中央に縦並びのメニュー（白文字＋暗い縁取り）が乗ります。メニューの背後には薄い暗がりを自動で重ねますが、上部と中央は模様が少ない方が読みやすくなります
- ファイル名や形式を変える場合は `src/ui/titleView.ts` の `BG_LANDSCAPE` / `BG_PORTRAIT` を変更してください

書体（Kaisei Tokumin、全画面共通）は Google Fonts から読み込みます。オフライン環境では明朝体で表示されます。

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
- **平均手番数**: RTA のタイムの目安

# タイトル背景画像 生成プロンプト

リバーシDX のタイトル画面用背景（横長・縦長の 2 枚）を画像生成 AI で作るためのプロンプト集。

| ファイル | 使われる画面 | サイズの目安 |
| --- | --- | --- |
| `public/title-bg-landscape.jpg` | 横長（PC・スマホ横持ち） | 16:9、2560×1440 |
| `public/title-bg-portrait.jpg` | 縦長（スマホ縦持ちなど） | 9:16、1440×2560 |

---

## 1. 盤の配置表

列は左から **a〜h**、行は奥（画面上側）から **1〜8**。

|   | a | b | c | d | e | f | g | h |
|---|---|---|---|---|---|---|---|---|
| **1** | ・ | ・ | 白 | 黒 | ・ | 白 | ・ | ・ |
| **2** | ・ | 💣 | 白 | 白 | 黒 | 黒 | 💣 | ・ |
| **3** | 白 | 🛡 | 黒 | 白 | 黒 | 白 | 🛡 | 黒 |
| **4** | 💣 | 黒 | 白 | **白** | **黒** | 黒 | 白 | 💣 |
| **5** | 💣 | 白 | 黒 | **黒** | **白** | 白 | 黒 | 💣 |
| **6** | 黒 | ＋ | 黒 | 白 | 白 | 黒 | ＋ | 白 |
| **7** | ・ | 🛡ヒビ | 白 | 黒 | ・ | 白 | 黒 | ・ |
| **8** | ・ | ・ | 黒 | 白 | ・ | ・ | 白 | ・ |

- **記号**: ・＝空きマス／💣＝ボム石／🛡＝ロック石（盾）／🛡ヒビ＝ヒビ入りロック石／＋＝クロス石。特殊石はすべて黒い石の上に描く。
- **太字**: 中央の 4 マス（d4・e4・d5・e5）。リバーシの初期配置（左上・右下＝白、右上・左下＝黒）。
- **特殊石の位置**: 左右の端の列（a・b・g・h）だけに置く。中央の 2 列（d・e）は通常の石のみ。
- **稲妻**: 左右それぞれボム 3 個をつなぐ（左: b2・a4・a5／右: g2・h4・h5）。c〜f 列には稲妻・火花を入れない。

---

## 2. 横長版プロンプト（`title-bg-landscape.jpg`）

```text
Pixel art key visual for a video game title screen, 16:9 widescreen, 2560x1440.
A dark industrial sci-fi chamber: riveted dark metal walls, heavy chains hanging from the upper left and upper right corners, pipes along the walls, faint green circuit lines glowing on the walls.
In the lower half of the image, a large reversi (othello) board seen from a slightly elevated front view, centered horizontally. The board is exactly 8 columns by 8 rows (64 squares), all squares the same dark-green riveted metal tile with thin dark grid lines, inside a thick dark metal frame. Stones are chunky discs.

Board layout (follow exactly). Rows are listed from the far row at the top (row 1) to the near row at the bottom (row 8). Within each row, squares are listed from left to right (columns a to h).
Key: W = plain white stone, B = plain black stone, BOMB = black stone with a small round bomb and a lit fuse on top, SHIELD = black stone with a silver shield emblem, CRACKED = black stone with a cracked silver shield, PLUS = dark stone with a glowing orange plus sign "+", EMPTY = empty square.
Row 1: EMPTY, EMPTY, W, B, EMPTY, W, EMPTY, EMPTY
Row 2: EMPTY, BOMB, W, W, B, B, BOMB, EMPTY
Row 3: W, SHIELD, B, W, B, W, SHIELD, B
Row 4: BOMB, B, W, W, B, B, W, BOMB
Row 5: BOMB, W, B, B, W, W, B, BOMB
Row 6: B, PLUS, B, W, W, B, PLUS, W
Row 7: EMPTY, CRACKED, W, B, EMPTY, W, B, EMPTY
Row 8: EMPTY, EMPTY, B, W, EMPTY, EMPTY, W, EMPTY
The four center squares (row 4 and row 5, columns d and e) are W, B / B, W — all four are occupied by plain stones.
Electric-blue lightning arcs connect the three bombs on the left side (row 2 column b, row 4 column a, row 5 column a) and the three bombs on the right side (row 2 column g, row 4 column h, row 5 column h), with small orange sparks around them. No lightning or sparks in columns c to f.

The top 35% of the image is dark and simple (dim wall and ceiling) to leave room for a large title logo.
Moody low-key lighting, deep navy and dark teal shadows, accents of electric blue and warm orange. Crisp 16-bit style pixel art, clean pixel clusters, no blur.
No text, no letters, no logo, no UI, no watermark.
```

---

## 3. 縦長版プロンプト（`title-bg-portrait.jpg`）

```text
Pixel art key visual for a mobile game title screen, vertical 9:16 portrait, 1440x2560.
A tall dark industrial sci-fi shaft: riveted dark metal walls, catwalks and pipes on both sides, heavy chains hanging down the left and right edges, faint green circuit lines glowing on the walls.
In the lower-middle part of the image (roughly from 45% to 80% of the height), a reversi (othello) board seen from a slightly elevated front view, filling most of the width. The board is exactly 8 columns by 8 rows (64 squares), all squares the same dark-green riveted metal tile with thin dark grid lines, inside a thick dark metal frame. Stones are chunky discs.

Board layout (follow exactly). Rows are listed from the far row at the top (row 1) to the near row at the bottom (row 8). Within each row, squares are listed from left to right (columns a to h).
Key: W = plain white stone, B = plain black stone, BOMB = black stone with a small round bomb and a lit fuse on top, SHIELD = black stone with a silver shield emblem, CRACKED = black stone with a cracked silver shield, PLUS = dark stone with a glowing orange plus sign "+", EMPTY = empty square.
Row 1: EMPTY, EMPTY, W, B, EMPTY, W, EMPTY, EMPTY
Row 2: EMPTY, BOMB, W, W, B, B, BOMB, EMPTY
Row 3: W, SHIELD, B, W, B, W, SHIELD, B
Row 4: BOMB, B, W, W, B, B, W, BOMB
Row 5: BOMB, W, B, B, W, W, B, BOMB
Row 6: B, PLUS, B, W, W, B, PLUS, W
Row 7: EMPTY, CRACKED, W, B, EMPTY, W, B, EMPTY
Row 8: EMPTY, EMPTY, B, W, EMPTY, EMPTY, W, EMPTY
The four center squares (row 4 and row 5, columns d and e) are W, B / B, W — all four are occupied by plain stones.
Electric-blue lightning arcs connect the three bombs on the left side (row 2 column b, row 4 column a, row 5 column a) and the three bombs on the right side (row 2 column g, row 4 column h, row 5 column h), with small orange sparks around them. No lightning or sparks in columns c to f.

The top 40% of the image is dark and simple (dim shaft, ceiling structure) to leave room for a large title logo and a vertical menu.
The bottom 15% is dark floor machinery with little detail.
Moody low-key lighting, deep navy and dark teal shadows, accents of electric blue and warm orange. Crisp 16-bit style pixel art, clean pixel clusters, no blur.
No text, no letters, no logo, no UI, no watermark.
```

---

## 4. ネガティブプロンプト（両方共通）

```text
text, letters, logo, watermark, signature, UI, buttons, numbers,
empty center squares, missing stones in the middle, X-shaped cross symbol,
board with more or fewer than 8 columns or 8 rows, irregular grid,
glass tiles, tiles of different color, special squares, highlighted squares,
lightning in the center, sparks in the center, bright background, cluttered top area,
people, characters, blurry, photorealistic, 3D render, low resolution
```

---

## 5. 生成のコツ

- **横長版から作る**: 先に横長版を作り、気に入ったものを参考画像として渡して縦長版を作る（image-to-image、または「この画像と同じ画風・同じ部屋で縦構図に」と指示）。2 枚の部屋や石の描き方がそろいやすい。
- **参考画像を併用する**: 画像生成 AI は「何行目の何列目」の指定を完全には守れないことが多い。ツールが参考画像に対応していれば、配置表を真上から描いた簡単な図を一緒に渡すと配置が守られやすい。
- **何枚か生成して選ぶ**: 細かい配置のずれは許容し、下のチェックポイントを満たすものを選ぶのが現実的。

## 6. チェックポイント

1. 中央の 4 マスに石があるか（左上・右下が白、右上・左下が黒）
2. 盤が 8×8 になっているか
3. クロス石の印が「＋」になっているか（「×」ではない）
4. 稲妻・火花が左右だけで、中央の列が静かか
5. 上部が暗くシンプルで、タイトル（縦長版はメニューも）を載せる余白があるか

## 7. 差し替え手順

1. できた画像を同じファイル名で `public/` に上書きする（JPEG で保存する場合は画質 90 以上）
2. `npm run dev` でタイトル画面の見え方を確認する（PC・スマホ縦・スマホ横）
3. コミットして `main` に push すると、GitHub Actions が GitHub Pages の公開版も自動で更新する

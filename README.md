# door to door to (d2d2)

自動生成されたマップを一人称で歩き、鍵のパーツ3つを集めて出口のドアを開け、次のステージへ進むことを繰り返すブラウザゲーム。
設計は「自動生成3D探索ゲーム 設計メモ」(Claude Docs)に従う。Three.js + TypeScript + Vite。

## 使い方

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # 生成・当たり判定のテスト
npm run build      # dist/ に静的ファイルを出力
npm run layouts -- --theme desert --count 48 --run 1   # 2Dレイアウトを out/layouts/*.png に出力(sheet.png は一覧)
npm run assets     # 非公開の音源(../d2d2-assets)を public/audio にコピー
npm run credits    # 素材のメタデータから CREDITS.md を生成
```

### ドアの取り込み

```sh
npm run fetch:sketchfab -- search                   # Sketchfab の CC0 / CC BY・DL可のドア候補を列挙
npm run fetch:sketchfab -- sheet 0 48               # 候補のサムネイル一覧(assets-src/sketchfab/sheet-0.png)
npm run fetch:sketchfab -- get <uid>                # glTF を取得(要 .env.local の SKETCHFAB_TOKEN。コミットしない)
npm run fetch:polyhaven -- large_castle_door        # Poly Haven(CC0)から assets-src/ に取得
npm run import:door -- assets-src/polyhaven/large_castle_door/large_castle_door.gltf \
  --id ph-large-castle-door --open double --tags castle,medieval
npm run credits
```

`import:door` は正面を +z にそろえ(`--front`)、実寸に合わせ(`--height`)、原点を敷居の中央へ移し、
ポリゴンを `--tris`(既定 3000)まで減らし、テクスチャを 128px 以下のベースカラーだけにして
`public/doors/<id>.glb` と `public/doors/catalog.json` に書き出す。開口は `--opening 1.2x2.1` で指定(省略時は外寸から推定)。
ライセンスは CC0 / CC BY のみ受け付け、出典・作者は同じフォルダの `source.json` か引数から記録する。
ドアの確認は `npm run dev` で `/debug/doors.html`(正面と背面)、鍵パーツは `/debug/keys.html`、彫刻は `/debug/statues.html`。

彫刻は `npm run fetch:sketchfab -- --set statues search|sheet|get ...` で候補を集め、`npm run import:statue -- <model> --id <id> [--kind figure|bust|reclining] [--upright x] [--turn 90]` で取り込む。

### 効果音と BGM

音源(効果音ラボの効果音、BGM)は規約上ファイルの再配布ができないため、非公開リポジトリ
`kinyonez/d2d2-assets` に置き、公開リポジトリには含めない。ローカルでは隣に clone して
`npm run assets` で `public/audio/`(git 管理外)へコピーする。GitHub Actions は読み取り専用の
deploy key(シークレット `ASSETS_DEPLOY_KEY`)で取得し、ビルドにだけ組み込む。

`audio/manifest.json` に登録した効果音を鳴らし(複数テイクからランダム)、登録がない音はゲーム内で合成する。
BGM は `bgm` に並べた曲からステージごとに1曲を選んでループし、ステージの切り替わりでフェードする。
各ファイルは `credits` に出典とライセンスを書く(テストで確認)。音源がない環境ではこのテストは飛ばされる。

公開: `main` に push すると GitHub Actions(`.github/workflows/pages.yml`)がテストとビルドを行い、
GitHub Pages(https://kinyonez.github.io/d2d2/)へデプロイする。Actions タブから手動実行もできる。

URL パラメータ:

- `?seed=123`: ランのシードを固定(省略時は起動ごとにランダム)
- `?stage=5`: 開始ステージ番号
- `?theme=palace|desert|canal|museum|islamic|namib`: 全ステージのテーマを固定
- `?door=<id>`: ドアを固定(例 `ph-large-castle-door`)
- `?style=venice|chinese|levant`: 水路都市の様式を固定
- `?fx=0`: 初代PS風の描画(低解像度・頂点スナップ・減色)を切る
- `?affine=0..1`: テクスチャの歪みの強さ(既定 0.6、酔う場合は下げる)
- `?lines=240`: 低解像度描画の行数
- `?debug`: シード・座標・fps を表示し、`window.__game` を公開

操作: WASD / 矢印で移動、マウスで視点、Shift で走る、M / Tab で全体マップ、Esc で一時停止(BGM と効果音の音量設定、ゲームの終了と結果表示)。

## 構成

生成は 2D 層(エンジン非依存の純粋ロジック)と 3D 層に分かれている。

| パス | 内容 |
| --- | --- |
| `src/core/rng.ts` | シード付き乱数(mulberry32)とシード派生 |
| `src/core/grid.ts` | 0.5m セルのグリッドと BFS |
| `src/gen/types.ts` | 共通中間表現 `StageLayout` |
| `src/gen/palace.ts` | 宮殿ジェネレータ(BSP → 分割線グラフ → 廊下の木 → 扉 → 入口・出口・鍵) |
| `src/gen/desert.ts` | 砂漠ジェネレータ(風向 → 線状丘陵と切れ目 → バルハン → 高さ場とマスク → 配置 → 最も開けた場所にオアシス/デッドフレイ)。ナミブは同じ生成器の別パラメータ |
| `src/gen/canal.ts` | 水路都市ジェネレータ(蛇行する水路 → 街区 → 広場 → 少し傾いた分割線で道 → 広場の開口 → 橋の全域木 → 袋小路に入口・出口) |
| `src/core/poly.ts` | 多角形の演算(polygon-clipping)とラスタライズ |
| `src/gen/museum.ts` | 美術館ステージ(宮殿の間取りそのままに、彫刻の台座とベンチを置く) |
| `src/gen/courtyard.ts` | 宮殿系(宮殿・美術館・イスラム宮殿)の中庭: 大きな部屋を1つ吹き抜けにし、柱廊・泉・植栽を置く |
| `src/gen/statues.ts` | 宮殿(西洋)の大きな部屋に彫刻の台座を置く |
| `src/gen/validate.ts` | 到達性・距離の検証 |
| `src/gen/stage.ts` | パイプライン(シード決定 → 生成 → 検証 → 失敗時は派生シードで再生成) |
| `src/gen/debugImage.ts` | レイアウトの画像化(Node とブラウザ共通) |
| `src/game/level.ts` | テーマ別ビルダーの振り分け |
| `src/game/palaceBuilder.ts` | 宮殿の 3D 化(灰色の箱) |
| `src/game/desertBuilder.ts` / `terrain.ts` / `desertFeatures.ts` | 砂漠の 3D 化(2m 格子の高さ場メッシュ、遠景の砂丘、オアシスとデッドフレイ) |
| `src/game/canalBuilder.ts` | 水路都市の 3D 化(建物の多角形の押し出し、水面、縁石、橋、外周の建物) |
| `src/game/ps1.ts` | 描画パイプライン(低解像度ターゲット、頂点スナップ、アフィン風テクスチャ、15bit 減色とディザ)、手続きテクスチャ、空のグラデーション |
| `src/game/facades.ts` | 水路都市のファサード装飾(様式別の窓、帯、軒、コーニス、煙突、マシュラビーヤ、胸壁) |
| `src/game/palaceDecor.ts` | 宮殿の室内装飾(幅木、腰長押、廻り縁、付け柱、扉の額縁、天井の梁) |
| `src/game/geom.ts` | 壁ローカル座標での箱・アーチの配置、ジオメトリの結合 |
| `src/game/museumBuilder.ts` / `artworks.ts` | 美術館の 3D 化(白い展示室、絵画と解説パネル、天井の照明スリット、彫刻とベンチ)と手続き生成の抽象画 |
| `src/game/islamicBuilder.ts` | イスラム宮殿の 3D 化(タイルの腰壁、透かし彫りの漆喰、ムカルナス、杉の格天井、真鍮のランタン) |
| `src/game/courtyardBuilder.ts` | 中庭の 3D 化(様式別の列柱とアーチ、泉や水盤、植栽) |
| `src/title.ts` / `public/title/` | タイトル画面の背景(各テーマの出口扉の正面カットを約5秒ごとにクロスフェード。画像はゲーム画面から撮影) |
| `src/game/player.ts` | 一人称移動と walkable マスクへの円の押し戻し |
| `src/game/exploration.ts` | レイによる探索済みマスクの更新 |
| `src/game/minimap.ts` / `keyHud.ts` | ミニマップと鍵パーツ HUD |
| `src/game/keyParts.ts` | 鍵パーツの手続き生成(接合部の規格を共通化) |
| `src/game/doors.ts` / `doorCatalog.ts` | ドア(取り込んだ glTF と手続き生成の代替) |
| `src/game/audio.ts` | 効果音(サンプル再生と合成のフォールバック) |
| `src/game/game.ts` | ステージの読み込み、取得・解錠・遷移 |
| `tools/layouts.ts` | レイアウト画像の一括出力 |
| `tools/import-statue.ts` | 有名彫刻のスキャンを白大理石のローポリ複製に正規化(`public/statues/`) |
| `tools/import-door.ts` / `fetch-polyhaven.ts` / `credits.ts` | ドアの取り込みと正規化、素材の取得、クレジット生成 |

## 進捗(設計メモの実装順序)

- [x] 1. 2D 生成器(宮殿)とデバッグ表示
- [x] 2. 灰色の箱での 3D 化と移動
- [x] 3. ゲームの一周(パーツ取得、合体、解錠、次ステージへの遷移)
- [x] 4. ミニマップと鍵 HUD
- [x] 5. 砂漠
- [x] 6. 水路都市(1様式の灰色の箱。様式の作り分けは手順9で)
- [x] 7. 描画(低解像度化、頂点スナップ、減色、空、白基調の色)
- [ ] 8. 鍵とドアの中身(パーツ各10種、ドア29種の取り込み、効果音の仕組みは済み。録音サンプルは未)
- [ ] 9. アセットの拡充

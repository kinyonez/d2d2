# door to door to (d2d2)

**▶ 遊ぶ: https://kinyonez.github.io/d2d2/** (PC ブラウザ。マウスとキーボード)

自動生成されたマップを一人称で歩き、鍵のパーツ3つを集めて出口のドアを開け、次のステージへ進むことを繰り返すブラウザゲーム。
初代 PlayStation 風の描画(低解像度・頂点スナップ・15bit 減色)で、実在の建築や名作彫刻を粗く映す。
Three.js + TypeScript + Vite。

## モード

- **通常モード**(既定): 下表の全パターン(テーマと、水路都市・ホテル・スペースポート・列車の各様式、計 15)を、ランのシードで決めた順に1回ずつ巡り、巡り終えると新しい順でまた巡る(同じパターンが続くことはない)。宮殿・美術館・イスラム宮殿・水路都市(3様式)・オフィス・スペースポート(クリーン)・列車(オリエント急行)では、約5割の確率でマップのどこかに**黒猫**がいる。宮殿・美術館・イスラム宮殿では中庭の噴水や水盤の脇で水を飲み(舌で水を舐め、時々顔を上げる)、水路都市では橋の欄干の上に座って前足を舐めて毛づくろいしていて(中東風では猫のいる所だけ狭間がない)、オフィスでは PC の前のキーボードの上におすわりしてこちらを見ている(首の回る範囲では首で追い、それを越えると腰を浮かせて前足を踏み替えながら座り直して向きを変える。背後のモニターの方へは向かない)。スペースポートでは案内カウンターの上で横向きに丸まって寝ている(呼吸と耳・尻尾がぴくりと動く)。オリエント急行では一等寝台車のコンパートメントのソファの上で同じように寝ている(鍵のあるコンパートメントは避ける)。猫に触れる(鍵と同じ判定。仕切りの向こうからは届かない)と猫が鳴いてこちらを見上げ、マップに猫の足跡マークがつく。**3回猫に会う**と、次に猫がいるマップが**最終マップ**になり、鍵はない。入ると猫の鳴き声が聞こえ、正面に黒猫がいる。猫は出口へ向かってプレイヤーより少し速く(歩いていれば歩く速さの、走っていれば走る速さの 1.12 倍)走っていき、離れすぎると(7m)立ち止まって座り、振り返って鳴く。近づくとまた走り出す。出口は半開きのアパートの玄関ドアで、猫はその隙間から入って消える。後を追って入ると**部屋**(用意した間取り図と家具配置をもとにした 1LDK。廊下だけ図より広げて 0.92m。ベランダの戸と机の前の窓はグレーのカーテンが閉まり、東の窓は白いレースのカーテン越しに夜景が見える)に着く。猫は部屋にはおらず、机のディスプレイの中にだけいる。ディスプレイには最終マップで猫を映した画面(猫が視界の中央付近・6m 以内・壁の陰でないときに撮る。最後までそうならなければ、猫がドアに入るときに猫の方を向いた画面を撮る)から始めて、このランの各ステージのプレイ画面が順に映っていて(猫の声もそちらから聞こえる)、その前まで行くとエンディング(椅子に座り、猫の映った最終マップの画面へ寄って白くフェード → The End と結果表示)。最終マップと部屋では BGM は鳴らない。
- **インフィニティモード**: タイトル画面で **Infinity mode (endless)** にチェック。従来どおり、ステージごとにテーマをランダムに選び、終わりなく続く(猫は出ない)。

**Hard mode (no map)** はどちらのモードとも組み合わせられる。

## ステージ

通常モードでは上の順に、インフィニティモードではステージごとにランのシードから選ばれる。

| テーマ | 内容 |
| --- | --- |
| 宮殿 `palace` | 部屋と廊下の間取り。大理石の市松床、部屋ごとの絹張りの壁、金の装飾、シャンデリア、名作彫刻のレプリカ、柱廊のある中庭 |
| 美術館 `museum` | 宮殿の間取りを現代美術館の展示室に。手続き生成の抽象画と解説パネル、台座の彫刻、ベンチ、ピロティの中庭 |
| イスラム宮殿 `islamic` | 宮殿の間取りをアルハンブラ風に。タイルの腰壁、漆喰の透かし彫り、ムカルナス、ペルシャ絨毯、キブラ側の壁のミフラーブ、細長い水盤の中庭 |
| 砂漠 `desert` | 線状丘陵とその切れ目、バルハン。最も開けた場所にオアシス |
| ナミブ `namib` | 赤い砂の高い砂丘。最も開けた場所にデッドフレイ(白い粘土の盆地と枯れ木) |
| 水路都市 `canal` | 蛇行する水路と橋、少し傾いた道の網目、広場。ベネチア風・中国(江南)風・中東風の3様式。扉は各建物の2辺まで(他の辺は窓)。ベネチア風・中東風では、通りを挟んで向かい合う建物の組の約2割が通りの上でつながり、通りはその下を抜ける通り抜け(ソットポルテゴ / サバト)になる。江南風は2階建てまでで(1階建ては約4軒に1軒)、全ての家が水路と平行な棟の切妻屋根(奥行きが深い家は棟を並べる)。2階は軒側に少し下がり、腰屋根がつく。一部の妻壁は段状の白い防火壁(馬頭墙)、2階は板壁と格子窓の家も。水際の扉の前に石段(河埠頭)、水路に烏篷船、軒に赤い提灯 |
| ホテル `hotel` | 中廊下の両側に同じ大きさの客室が並ぶホテルの1フロア。出口は廊下の端。東京(1990年代のビジネスホテル、小窓の外は1980年代の新宿風のネオン街)とマイアミ(1980年代のリゾート、全面ガラスの外は等間隔に並ぶプール・ヤシ・道路・海)の2様式。マイアミでは同じ区画の隣り合う2室をぶち抜いたスイートが1つある(廊下に金の枠と SUITE のプレート)。テラスの上へ 3.5m 張り出した2層分のガラス張りのベイまで続く吹き抜けのメゾネットで、廊下側の奥はバスルームの上のロフト(寝室。縁はガラスの手すりと植栽)。吹き抜けには、一段掘り下げた円形のソファラウンジ(窓側は段を下りて入れ、奥は壁に沿った円弧のソファ、中央にガラスと金の丸テーブル)、窓際の角に床と同じ石の段付きデッキに埋め込んだジャグジー、ロフトへ上がる白い螺旋階段(金の手すり)。白いソファと背の高いヤシ・チャメロプスの鉢植え。このスイートの中だけは夕暮れで、窓の外の海に夕日が沈む。ロフトの下の壁には鏡張りのバーとバックライトのガラスブロック、天井にはクリスタルのシャンデリアとピンクのネオン |
| スペースポート `spaceport` | 惑星の軌道上の宇宙港。ランダムに散らした点を交差しない直線(1点に1〜4本)で結び、点ごとに小さい円(通路の交点)か大きい円(待合・出発・到着ホール)を置いて通路でつなぐ。入口・出口はホールの搭乗ゲート、鍵はホールに。クリーン(白い古典 SF 風のドームホール、6つの窓と壁、窓に向いた2列の湾曲ベンチと向かい合う花弁形・S字のベンチ、案内カウンター、継ぎ目・小さな記号・注意書きのある白いカバーの壁と、所々の継ぎ目から少しだけ覗く機構、右側通行の動く歩道と窓のある通路、窓の外に星と停泊中の宇宙船)とダーティ(暗く狭い宇宙船内のような部屋、機器・ダクト・配管・配線・ディスプレイ、小さな丸窓)の2様式 |
| オフィス `office` | 1990年代アメリカのオープンオフィス。格子状の通路の間に、目の高さより少し低いパーティションで区切った正方形のキュービクルが 2×2 で並ぶ。各キュービクルは外側の角(通路の交差部)に向いて開いている。北の壁は1列目のキュービクルに接し、縦の通路の突き当たりに入口と出口(離れた2本)。南の辺はブラインドの下りたカーテンウォールで、窓の外は昼の街。1ブロックおきのキュービクルの交点に柱。L 字の机にベージュのブラウン管 PC、固定電話、頭上のバインダー棚、サイドワゴン、レターケース、赤い椅子。鍵は3つのキュービクルの机の上にあり、パーティションに隠れて近づくか入口からのぞかないと見えない。パーティションの配色は2種(濃い青緑の布と黒い枠 / 明るいグレーとミントの帯) |
| 列車 `train` | 7〜12 両の客車が一列につながった列車。最初の車両の端の壁に入口、最後の車両の端の壁に出口があり、車両の間は幌のついた貫通路でつながる。鍵は3つの別々の車両に1つずつ、座席・ベッド・テーブルなどの上に置かれる。列車は走っていて、窓の外の景色が流れていく。2様式: **オリエント急行**(2009年まで走っていたワゴン・リ社の客車がモデル。片側廊下と個室の一等寝台車(ソファベッド・窓際のテーブル・寄木細工の洗面台・肘掛け椅子)と二等寝台車(2段ベッド)、食堂車(端に厨房、4人掛けと2人掛けのテーブル)・バー車(カウンターと酒棚・ベビーグランドピアノ・タブチェア)・ラウンジ車(向かい合う肘掛け椅子・ソファ・書き物机)を各1両、編成の途中に。マホガニーの寄木細工、真鍮、アーチ天井、ラリック風のガラスパネル、赤い絨毯。窓の外は緑の草原と森、電信柱、山小屋、丘と雪をかぶった山) / **ニューヨーク 1980年代の地下鉄**(落書きだらけのステンレスの車体と天井、両側のロングシート、4組の側扉、ポールとつり革、片隅の運転室、蛍光灯(いくつかはちらつく)、広告、床の新聞。鍵はロングシートの上。窓の外はトンネルの壁と作業灯、線路の間の柱) |

## 操作

WASD / 矢印で移動、マウスで視点、Shift で走る、M / Tab で全体マップ、P でフォトモード(地図・鍵の取得状況などの表示をすべて消す。もう一度押すと戻る。スクリーンショット用)、Esc で一時停止(BGM・効果音の音量、ゲームの終了と結果表示)。

スマホ(横持ち): 画面の左半分に触れた所に移動スティックが出て、外側の点線の輪まで倒すと走る。右半分をなぞって視点。右上のミニマップをタップで全体マップ、左上のボタンで一時停止(タップで再開)、その隣のカメラボタンでフォトモード(表示がすべて消え、移動と視点はそのまま使える。画面を短くタップすると戻る)。開始時に全画面にし、対応するブラウザでは横向きに固定する。縦持ちにすると「横向きにして」の画面になって止まり、横に戻すと続きから。タッチ操作は `pointer: coarse` の端末で有効になり、`?touch` / `?touch=0` で強制できる。

タイトル画面の ENTER.EXE で **Hard mode (no map)** にチェックを入れて Enter を押すと、ミニマップも全体マップも出ないハードモードで始まる(その回のプレイ中ずっと。結果画面にも表示)。**Infinity mode (endless)** にチェックするとインフィニティモードになる(上記「モード」)。

## 開発

```sh
npm install
npm run assets     # 非公開の音源(../d2d2-assets)を public/audio にコピー(なければ効果音は合成、BGM なし)
npm run dev        # http://localhost:5173
npm test           # 生成・当たり判定・素材メタデータのテスト
npm run build      # dist/ に静的ファイルを出力
npm run layouts -- --theme desert --count 48 --run 1   # 2D レイアウトを out/layouts/*.png に出力(sheet.png は一覧)
npm run credits    # 素材のメタデータから CREDITS.md と public/credits.html を生成
```

URL パラメータ(デバッグ用):

- `?seed=123`: ランのシードを固定(省略時は起動ごとにランダム)
- `?stage=5`: 開始ステージ番号
- `?cats=3`: 通常モードで、すでに猫に会った回数(3 にして `?cat` と合わせると、最初の猫マップが最終マップになる)
- `?cat` / `?cat=0`: 通常モードで、猫が出られるマップには必ず猫を出す / 出さない
- `?touch`: スマホ用のタッチ操作にする(`?touch=0` で無効)
- `?room`: 最後の部屋から始める(ディスプレイにはまだプレイ画面がないのでタイトルを表示)
- `?theme=palace|museum|islamic|desert|namib|canal|hotel|spaceport|office|train`: 全ステージのテーマを固定
- `?style=venice|chinese|levant`: 水路都市の様式を固定 / `?style=tokyo|miami`: ホテルの様式を固定 / `?style=clean|dirty`: スペースポートの様式を固定 / `?style=orient|subway`: 列車の様式を固定
- `?door=<id>`: ドアを固定(例 `ph-large-castle-door`)
- `?fx=0`: 初代 PS 風の描画(低解像度・頂点スナップ・減色)を切る
- `?vhs` / `?vhs=0`: 古い VHS テープ風の画(にじみ・ノイズ・トラッキングの乱れ)を入れる / 切る(ふだんはポーズ画面の設定 VHS tape で切り替え。既定はオフ)。最後の部屋では、オンでもかからない
  - `?vhsmusic` / `?vhsmusic=0`: VHS のとき、BGM も古い VHS から録った音のようにする / しない(設定は Music too。既定はオン)
  - `?film` / `?film=0`: VHS のとき、8mm フィルム(スーパー 8)をダビングした画にする / しない。毎秒 18 コマに固定し、粒子・ほこり・傷・画面の揺れを薄く加える(設定は 8mm film。既定はオフ。操作と当たり判定は元の速さのまま)
- `?affine=0..1`: テクスチャの歪みの強さ(既定 0.2、酔う場合は下げる)
- `?lines=240`: 低解像度描画の行数
- `?debug`: シード・座標・fps を表示し、`window.__game` を公開
- `?sw`: localhost でもサービスワーカーを登録する(ビルド版のみ。`npm run preview` で PWA を確かめるとき)

確認用ページ(`npm run dev` 中): [`/debug/doors.html`](debug/doors.html)(ドアの正面と背面)、[`/debug/keys.html`](debug/keys.html)(鍵パーツ)、[`/debug/statues.html`](debug/statues.html)(彫刻)、[`/debug/cat.html`](debug/cat.html)(黒猫の姿勢。`?only=sit` などで1姿勢、`?seq=sit` で座り直しのコマ送り、`?notice=1` で触れた後)、[`/debug/exitdoors.html`](debug/exitdoors.html)(出口ドアの壁への収まり。左が現行、右が旧配置)。

### 公開

`main` に push すると GitHub Actions([`.github/workflows/pages.yml`](.github/workflows/pages.yml))が非公開の音源を取り込み、テストとビルドを行って GitHub Pages(https://kinyonez.github.io/d2d2/)へデプロイする。Actions タブから手動実行もできる。

PWA としてホーム画面に追加できる(全画面・横向き)。ビルド時に `dist/sw.js`([`src/sw.js`](src/sw.js) と `dist/` の全ファイルのハッシュ一覧)が生成され、初回アクセスでゲーム一式をキャッシュするのでオフラインでも遊べる。キャッシュ優先なので、新しいデプロイは裏で取り込まれ、次の起動から反映される(変わらないファイルは再ダウンロードしない)。アイコンは `npm run icons` で `public/favicon.svg` から生成。

## 素材

ライセンスは CC0 と CC BY のみ使う(ND・NC・SA は使わない)。出典・作者・ライセンスは取り込み時にメタデータへ記録し、`npm run credits` で [CREDITS.md](CREDITS.md) とゲーム内のクレジットページ([`public/credits.html`](public/credits.html)、結果画面からリンク)を生成する。

### ドア

[`public/doors/catalog.json`](public/doors/catalog.json) に 29 種(Sketchfab と Poly Haven)。

```sh
npm run fetch:sketchfab -- search                   # Sketchfab の CC0 / CC BY・DL 可のドア候補を列挙
npm run fetch:sketchfab -- sheet 0 48               # 候補のサムネイル一覧(assets-src/sketchfab/sheet-0.png)
npm run fetch:sketchfab -- get <uid>                # glTF を取得(要 .env.local の SKETCHFAB_TOKEN。コミットしない)
npm run fetch:polyhaven -- large_castle_door        # Poly Haven(CC0)から assets-src/ に取得
npm run import:door -- assets-src/polyhaven/large_castle_door/large_castle_door.gltf \
  --id ph-large-castle-door --open double --tags castle,medieval
```

`import:door` は正面を +z にそろえ(`--front auto` で自動)、実寸に合わせ(`--height`)、原点を敷居の中央へ移し、ポリゴンを `--tris`(既定 3000)まで減らし、テクスチャを 128px 以下のベースカラーだけにして `public/doors/<id>.glb` と `catalog.json` に書き出す。開口は `--opening 1.2x2.1`(省略時は外寸から推定)。出典・作者は同じフォルダの `source.json` か引数から記録する。

### 彫刻

[`public/statues/catalog.json`](public/statues/catalog.json) に 69 体。美術館スキャン(CC0 / CC BY)を白大理石のローポリ複製にしたもの。

```sh
npm run fetch:sketchfab -- --set statues search "Venus de Milo" ...   # 候補(assets-src/sketchfab/statues-candidates.json)
npm run fetch:sketchfab -- --set statues sheet 0 48
npm run fetch:sketchfab -- --set statues get <uid>
npm run import:statue -- <model> --id <id> [--kind figure|bust|reclining] [--upright x] [--turn 90]
```

テクスチャ・色・UV・法線を捨て、立像は高さ 2m、胸像は 0.75m、横臥像は長さ 2m にそろえ、約 3000 ポリゴンに減らす。

### 効果音と BGM

音源(効果音ラボの効果音と BGM)は規約上ファイルの再配布ができないため、非公開リポジトリ [kinyonez/d2d2-assets](https://github.com/kinyonez/d2d2-assets) に置き、公開リポジトリには含めない(閲覧には権限が必要)。

- ローカル: `d2d2-assets` をこのリポジトリの隣に clone し、`npm run assets` で `public/audio/`(git 管理外)へコピーする。別の場所なら `ASSETS_DIR=<path> npm run assets`。
- GitHub Actions: 読み取り専用の deploy key(シークレット `ASSETS_DEPLOY_KEY`)で取得し、ビルドにだけ組み込む。
- 猫の鳴き声は `meow` の 2 テイク(効果音ラボ)。振り返るときは短い方のテイクを 0.45 秒でフェードアウトさせた短い声。距離で小さくなり、左右に定位する。音源がない環境では合成音で代用する。
- 一覧: [`audio/manifest.json`](https://github.com/kinyonez/d2d2-assets/blob/main/audio/manifest.json)。効果音は複数テイクからランダムに鳴らし、登録がない音はゲーム内で合成する([`src/game/audio.ts`](src/game/audio.ts))。BGM は `bgm` の曲を全曲一巡するまで重複なしのランダム順(一巡ごとに並べ直し、同じ曲は続かない)でステージに1曲ずつ割り当ててループし、ステージの切り替わりでフェードする。継ぎ目のないループは [`tools/make-loops.py`](https://github.com/kinyonez/d2d2-assets/blob/main/tools/make-loops.py) で作る。
- 各ファイルは `credits` に出典とライセンスを書く(テストで確認。音源がない環境ではこのテストは飛ばされる)。

## 構成

生成は 2D 層(エンジン非依存の純粋ロジック。同じシードから必ず同じマップ)と 3D 層に分かれている。

| パス | 内容 |
| --- | --- |
| [`src/core/rng.ts`](src/core/rng.ts) | シード付き乱数(mulberry32)とシード派生 |
| [`src/core/grid.ts`](src/core/grid.ts) | 0.5m セルのグリッド、BFS、連結成分 |
| [`src/core/poly.ts`](src/core/poly.ts) | 多角形の演算(polygon-clipping)とラスタライズ |
| [`src/gen/types.ts`](src/gen/types.ts) | 共通中間表現 `StageLayout` |
| [`src/gen/stage.ts`](src/gen/stage.ts) | パイプライン(シード決定 → 生成 → 検証 → 失敗時は派生シードで再生成) |
| [`src/gen/palace.ts`](src/gen/palace.ts) | 宮殿の間取り(BSP → 分割線グラフ → 廊下の木 → 扉 → 入口・出口・鍵)。美術館・イスラム宮殿も共通 |
| [`src/gen/courtyard.ts`](src/gen/courtyard.ts) | 宮殿系の中庭(吹き抜けにする部屋、各辺の出入り口、柱、泉・水盤、植栽) |
| [`src/gen/statues.ts`](src/gen/statues.ts) / [`museum.ts`](src/gen/museum.ts) / [`mihrab.ts`](src/gen/mihrab.ts) | 宮殿の彫刻の台座、美術館の展示物、イスラム宮殿のミフラーブ |
| [`src/gen/desert.ts`](src/gen/desert.ts) | 砂漠(風向 → 線状丘陵と切れ目 → バルハン → 高さ場とマスク → 配置 → オアシス / デッドフレイ)。ナミブは別パラメータ |
| [`src/gen/hotel.ts`](src/gen/hotel.ts) | ホテル(中廊下で上下に二等分 → 外周から廊下へ1〜4本の太い壁 → 各区画を同じ幅の客室に割り、壁の位置を調整 → 扉を左右交互に → 家具を部屋座標で配置して床を塞ぐ) |
| [`src/gen/spaceport.ts`](src/gen/spaceport.ts) | スペースポート(点を間隔をあけて散らす → 全域木と追加の直線、交差・接近・開口の重なりを禁止 → 点ごとに小円/大円 → 行き止まりはホールにするか切る → 円の縁を6等分して壁と窓、通路の開口に合わせて回す → 遠いホールのゲートに入口・出口 → 家具で床を塞ぐ) |
| [`src/gen/canal.ts`](src/gen/canal.ts) | 水路都市(蛇行する水路 → 街区 → 広場 → 傾いた分割線で道 → 広場の開口 → 橋の全域木 → 袋小路に入口・出口 → ベネチア・中東は通りの上の通り抜け)。様式は計画にも効く(江南は2階まで) |
| [`src/gen/office.ts`](src/gen/office.ts) | オフィス(通路の格子 → 2×2 キュービクルのブロック、外側の角を開ける → 柱 → 家具をキュービクル座標で配置して床を塞ぐ → 北の壁の縦通路の端に入口・出口 → 机の上に鍵。0.1m セル) |
| [`src/gen/train.ts`](src/gen/train.ts) | 列車(車両の種類と順序 → 車両ごとに車両座標(0.1m 単位)で仕切り・扉・家具・鍵の置き場所 → 貫通路でつなぐ → 先頭と最後尾の端に入口・出口 → 3両に鍵。0.1m セル) |
| [`src/gen/run.ts`](src/gen/run.ts) | 通常モードのパターン一覧と巡る順序、場所の表示名 |
| [`src/gen/room.ts`](src/gen/room.ts) | 最後の部屋(間取り図の座標を 1 単位 = 1.15cm で写した床・壁・開口・家具。廊下は北へ広げて 0.92m。0.05m セル、プレイヤー半径 0.17m) |
| [`src/gen/validate.ts`](src/gen/validate.ts) | 到達性・距離の検証 |
| [`src/gen/debugImage.ts`](src/gen/debugImage.ts) | レイアウトの画像化(Node とブラウザ共通) |
| [`src/game/game.ts`](src/game/game.ts) | ステージの読み込み、取得・解錠・遷移、通常/インフィニティモード、最終マップと部屋、エンディング、一時停止と結果画面 |
| [`src/game/level.ts`](src/game/level.ts) | テーマ別ビルダーの振り分け |
| [`src/game/palaceBuilder.ts`](src/game/palaceBuilder.ts) / [`palaceDecor.ts`](src/game/palaceDecor.ts) | 宮殿の 3D 化(共通の壁・床・天井、室内装飾、彫刻、シャンデリア) |
| [`src/game/museumBuilder.ts`](src/game/museumBuilder.ts) / [`artworks.ts`](src/game/artworks.ts) | 美術館の 3D 化と手続き生成の抽象画 |
| [`src/game/islamicBuilder.ts`](src/game/islamicBuilder.ts) / [`rugs.ts`](src/game/rugs.ts) / [`mihrab3d.ts`](src/game/mihrab3d.ts) | イスラム宮殿の 3D 化、ペルシャ絨毯とミフラーブの手続き生成 |
| [`src/game/courtyardBuilder.ts`](src/game/courtyardBuilder.ts) | 中庭の 3D 化(様式別の列柱とアーチ、泉や水盤、植栽) |
| [`src/game/desertBuilder.ts`](src/game/desertBuilder.ts) / [`terrain.ts`](src/game/terrain.ts) / [`desertFeatures.ts`](src/game/desertFeatures.ts) | 砂漠の 3D 化(2m 格子の高さ場、遠景の砂丘、オアシスとデッドフレイ) |
| [`src/game/hotelBuilder.ts`](src/game/hotelBuilder.ts) / [`hotelScenery.ts`](src/game/hotelScenery.ts) / [`hotelTextures.ts`](src/game/hotelTextures.ts) / [`batch.ts`](src/game/batch.ts) | ホテルの 3D 化(客室の家具、廊下の自販機・観葉植物・絵、窓の外の夜の街/プールと海、看板や絨毯のテクスチャ) |
| [`src/game/spaceportBuilder.ts`](src/game/spaceportBuilder.ts) / [`spaceportPanels.ts`](src/game/spaceportPanels.ts) / [`spaceportTextures.ts`](src/game/spaceportTextures.ts) | スペースポートの 3D 化(回転体のドームと窓、丸い通路、白いカバーの継ぎ目とラベルと機構、動く歩道、搭乗橋と宇宙船、LED の流れる案内サイン、カメラに追従する星空、読めない文字のテクスチャ) |
| [`src/game/trainBuilder.ts`](src/game/trainBuilder.ts) / [`trainOrient.ts`](src/game/trainOrient.ts) / [`trainSubway.ts`](src/game/trainSubway.ts) / [`trainScenery.ts`](src/game/trainScenery.ts) / [`trainTextures.ts`](src/game/trainTextures.ts) | 列車の 3D 化(車体の殻・アーチ天井・窓・妻壁・貫通路、オリエント急行と地下鉄の内装、流れていく外の景色(地面と壁はテクスチャのスクロール、木や柱は周期的に繰り返す層)、寄木細工・布・絨毯・落書き・広告のテクスチャ) |
| [`src/game/canalBuilder.ts`](src/game/canalBuilder.ts) / [`canalStyles.ts`](src/game/canalStyles.ts) / [`canalShapes.ts`](src/game/canalShapes.ts) / [`facades.ts`](src/game/facades.ts) / [`jiangnan.ts`](src/game/jiangnan.ts) | 水路都市の 3D 化(様式別の配色・素材、屋根、アーチ橋、ファサード、通り抜け、江南の家の切妻屋根・セットバック・腰屋根・馬頭墙、烏篷船) |
| [`src/game/officeBuilder.ts`](src/game/officeBuilder.ts) | オフィスの 3D 化(パーティション、机と PC・電話・バインダー棚・ワゴン・椅子、システム天井と蛍光灯、柱、ブラインドのカーテンウォールと窓の外の街) |
| [`src/game/roomBuilder.ts`](src/game/roomBuilder.ts) / [`homeDoor.ts`](src/game/homeDoor.ts) | 部屋の 3D 化(夜の 1LDK、窓の外の夜景、プレイ画面を映すディスプレイ)、最終マップの出口と部屋の入口になる玄関ドア |
| [`src/game/cat.ts`](src/game/cat.ts) | 黒猫(関節つきのローポリモデル、走り・座り)と、最短経路を先導して半開きのドアへ入る追跡の挙動 |
| [`src/game/ps1.ts`](src/game/ps1.ts) | 描画パイプライン(低解像度ターゲット、頂点スナップ、アフィン風テクスチャ、15bit 減色とディザ)、手続きテクスチャ、空 |
| [`src/game/vhs.ts`](src/game/vhs.ts) | 劣化した VHS の再現(走査線ごとの信号処理。輝度と色の帯域制限、色ずれ、時間軸の揺れ、ヘッド切り替えノイズ、トラッキング、ドロップアウト)と、その前段の 8mm フィルムの質感 |
| [`src/game/vhsSound.ts`](src/game/vhsSound.ts) | BGM の VHS 風加工(モノラル化、帯域制限、音程の揺れ、飽和と粗い量子化、音切れ、ヒスノイズ、半音下げ) |
| [`src/game/geom.ts`](src/game/geom.ts) | 壁ローカル座標での箱・アーチ・板の配置、ジオメトリの結合 |
| [`src/game/player.ts`](src/game/player.ts) | 一人称移動と walkable マスクへの円の押し戻し |
| [`src/game/exploration.ts`](src/game/exploration.ts) / [`minimap.ts`](src/game/minimap.ts) / [`keyHud.ts`](src/game/keyHud.ts) | 視界による探索済みマスク、ミニマップと全体マップ、鍵パーツ HUD |
| [`src/game/keyParts.ts`](src/game/keyParts.ts) | 鍵パーツの手続き生成(持ち手・軸・鍵山 各 10 種、接合部の規格を共通化) |
| [`src/game/doors.ts`](src/game/doors.ts) / [`doorCatalog.ts`](src/game/doorCatalog.ts) / [`statueCatalog.ts`](src/game/statueCatalog.ts) | 取り込んだドアと彫刻の読み込み |
| [`src/game/audio.ts`](src/game/audio.ts) | 効果音と BGM(サンプル再生、合成のフォールバック、音量設定) |
| [`src/title.ts`](src/title.ts) / [`public/title/`](public/title/) | タイトル画面の背景(各テーマの出口扉の正面カットを約 5 秒ごとにクロスフェード) |
| [`tools/`](tools/) | レイアウト画像の出力、ドアと彫刻の取得・取り込み、音源のコピー、クレジット生成 |

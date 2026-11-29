# Word API

[English](./README.md) | **日本語**

670,741 語の英語単語リストと、漢字だけで書かれた日本語の単語 290,586 語のリストから単語を返す、依存ライブラリ不要の小さな REST API です。[Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) 上で動作し、データベースも KV もバンドラも不要です。

**[デモ](https://word-api.pages.dev)** · [MIT ライセンス](./LICENSE)

```bash
curl https://word-api.pages.dev/word
# {"word":"isothermally"}
```

## 特徴

- **英単語 670,741 語**を静的テキストファイルから直接配信
- **漢字だけで書かれた日本語の単語 290,586 語**（快晴・鬱憤・憤怒など）。27 のソース（JMdict・18 言語版の Wiktionary・日本語 WordNet・Wikidata・SudachiDict・Mozc・UniDic・NAIST-jdic・IPAdic・UniDic-CSJ）から統合。日本語のエンドポイントは英語とまったく同じように使え、漢字の単語が英語のエンドポイントに出ることはありません
- **GET と POST** — パラメータはクエリ文字列でも JSON ボディでも指定可能
- **ストレージコストゼロ** — KV / D1 不使用。単語リストは静的アセットで、アイソレートごとにメモリへキャッシュ
- **CORS 対応** — 任意のブラウザオリジンから呼び出し可能
- **一貫した JSON エラー**と適切なステータスコード（`400` / `404` / `405` / `413` / `500`）

## エンドポイント

`/random/`・`/all/`・`/search/` にはそれぞれ `english` と `japanese` があり、パラメータもレスポンスの形も同じです。

| メソッド | パス | 説明 |
|---|---|---|
| GET / POST | `/word` | ランダムな英単語を1つ、`?count=N` で重複のない N 個（`1`〜`100`） |
| GET / POST | `/random/english` | `/word` と同じ |
| GET / POST | `/random/japanese` | ランダムな日本語の単語を1つ、`?count=N` で重複のない N 個（`1`〜`100`） |
| GET / POST | `/all/english?limit=100&offset=0` | 全英単語をページネーション取得（`limit` は最大 1000、デフォルト 100）。`/all` は別名 |
| GET / POST | `/all/japanese?limit=100&offset=0` | 日本語の全単語をページネーション取得 |
| GET / POST | `/search/english?q=app` | 英単語を検索（`mode=prefix\|contains\|suffix`、`limit` は最大 1000）。`/search` は別名 |
| GET / POST | `/search/japanese?q=快` | 日本語の単語を検索 |
| GET / POST | `/words/:word` | 単語がリストに存在するか確認。漢字だけの語は日本語のリストで確認（[日本語の単語](#日本語の単語)を参照） |
| GET | `/words.txt` | 英単語の生データ（1行1語） |
| GET | `/kanji.txt` | 日本語の単語の生データ（1行1語） |
| GET | `/` | ランディングページ（ブラウザで試せます） |

`/words.txt`・`/kanji.txt`・`/` を除き、レスポンスはすべて JSON です。`GET` できる場所では `HEAD` も使えます。未対応メソッドは `405`、存在しないパスは `404` を返します。

### 例

```bash
# ランダムな単語を1つ
curl https://word-api.pages.dev/word
# {"word":"freighting"}

# ランダムな単語を5つ
curl "https://word-api.pages.dev/word?count=5"
# {"words":["realist","trehalose","bew","cantare","quantometer"],"count":5}

# ランダムな日本語の単語を3つ
curl "https://word-api.pages.dev/random/japanese?count=3"
# {"words":["水辺地区","空盒","配電器"],"count":3}

# 全単語のページネーション
curl "https://word-api.pages.dev/all?limit=3&offset=0"
# {"words":["0day","0days","0x"],"count":3,"total":670741,"limit":3,"offset":0}

curl "https://word-api.pages.dev/all/japanese?limit=3&offset=100"
# {"words":["一万回","一万坪","一万夜"],"count":3,"total":290586,"limit":3,"offset":100}

# 前方一致 / 部分一致 / 後方一致検索
curl "https://word-api.pages.dev/search?q=apple&limit=5"
# {"words":["apple","applebaum","applebee","applebees","appleberry"],"count":5,"query":"apple","mode":"prefix","limit":5}

curl "https://word-api.pages.dev/search?q=ing&mode=suffix&limit=3"
# {"words":["aahing","abalienating","abanding"],"count":3,"query":"ing","mode":"suffix","limit":3}

curl "https://word-api.pages.dev/search/japanese?q=日本&mode=contains&limit=3"
# {"words":["上代日本語","中世日本語","中古日本語"],"count":3,"query":"日本","mode":"contains","limit":3}

# 存在確認
curl https://word-api.pages.dev/words/apple
# {"word":"apple","exists":true,"length":5}

curl https://word-api.pages.dev/words/快晴
# {"word":"快晴","exists":true,"length":2}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/zzzznotaword
# {"word":"zzzznotaword","exists":false} [404]
```

### POST

クエリパラメータと同じ値を JSON ボディで渡せます。ボディの値がクエリより優先され、空ボディでも動作します。ボディは 16 KB までです。

```bash
curl -X POST https://word-api.pages.dev/word \
  -H 'content-type: application/json' -d '{"count":3}'
# {"words":["notaeums","chelodine","codd"],"count":3}

curl -X POST https://word-api.pages.dev/search \
  -H 'content-type: application/json' -d '{"q":"ing","mode":"suffix","limit":2}'

curl -X POST https://word-api.pages.dev/all/japanese \
  -H 'content-type: application/json' -d '{"limit":2,"offset":10}'
```

`/words/:word` では、ボディの `word` がパスより優先されます。クエリ文字列は使いません。

### 日本語の単語

日本語のリストには、漢字（々を含む）だけで書かれた語が入っています。食べる・お茶のように漢字と仮名が混ざった語は含みません。

`/words/:word` は、`:word` が漢字だけなら日本語のリストを、それ以外なら英単語のリストを確認します。そのため食べるは `404` になります。パーセントエンコードされたパス（`/words/%E9%AC%B1%E6%86%A4`）や POST ボディ（`{"word":"憤怒"}`）も使えます。入力は Unicode の NFC に正規化するので、U+FA68 のような CJK 互換漢字も通常の字（難、U+96E3）として扱います。`length` は文字数で、𠮟 は 1 です。

```bash
curl https://word-api.pages.dev/words/鬱憤
# {"word":"鬱憤","exists":true,"length":2}

curl -X POST https://word-api.pages.dev/words/x \
  -H 'content-type: application/json' -d '{"word":"憤怒"}'
# {"word":"憤怒","exists":true,"length":2}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/汉字
# {"word":"汉字","exists":false} [404]
```

### エラー

| ステータス | ボディ | 原因 |
|---|---|---|
| `400` | `{"error":"count must be an integer between 1 and 100"}` | 範囲外または数値でないパラメータ（クエリ文字列の数値は数字だけで書く必要があり、`1e2` は不可） |
| `400` | `{"error":"query parameter 'q' is required"}` | `q` なしの `/search` |
| `400` | `{"error":"mode must be a string"}` | JSON ボディの値の型が違う |
| `400` | `{"error":"invalid JSON body"}` | 不正な POST ボディ |
| `404` | `{"word":"...","exists":false}` | リストに存在しない単語 |
| `404` | `{"error":"not found"}` | 存在しないパス |
| `405` | `{"error":"method not allowed"}` | GET / HEAD / POST / OPTIONS 以外 |
| `413` | `{"error":"request body must be at most 16384 bytes"}` | 16 KB を超える POST ボディ |
| `500` | `{"error":"internal error"}` | 予期しないサーバーエラー |

## 仕組み

- `data/words.txt`（約 6.6 MB）と `data/kanji.txt`（約 3 MB）は、どちらもソート済みの 1 行 1 語のファイルで、ビルド時に `public/` へコピーして静的アセットとして配信します。
- Functions はアイソレートごとに `env.ASSETS.fetch()` で各リストを一度だけ読み込み、テキストと各行の開始位置（`Uint32Array`）をモジュールスコープに保持します。2 つのリストで約 13 MB です。読み込みは `ctx.waitUntil()` に渡すので、読み込みを始めたリクエストが途中で切断されても、待っている他のリクエストのために最後まで続きます。
- 存在確認と前方一致検索は二分探索、部分一致と後方一致の検索は `indexOf` でテキストを走査します。
- 乱数は `crypto.getRandomValues()` とリジェクションサンプリングを使用（剰余の偏りなし）。1 回のレスポンスに同じ語は入りません。
- 静的ファイルは `public/_routes.json` で Functions を通さずに配信し、それ以外の存在しないパスには catch-all の Function が JSON の `404` を返します。
- データは読み取り専用のため、KV / D1 / R2 は不要です。

## プロジェクト構成

```
.
├── data/
│   ├── words.txt              # 英単語リスト（670,741 行）
│   └── kanji.txt              # 漢字の単語リスト（290,586 行、scripts/build-kanji.mjs で生成）
├── functions/
│   ├── _lib/words.ts          # 共有: リストの読み込み/キャッシュ、検索、JSON応答、CORS、引数の解析、乱数
│   ├── _lib/kanji.ts          # 日本語のリストと漢字の判定
│   ├── [[path]].ts            # 存在しないパスに JSON の 404 を返す
│   ├── word.ts                # GET/POST /word
│   ├── random/english.ts      # GET/POST /random/english（/word と同じ）
│   ├── random/japanese.ts     # GET/POST /random/japanese
│   ├── all.ts                 # GET/POST /all
│   ├── all/english.ts         # GET/POST /all/english（/all と同じ）
│   ├── all/japanese.ts        # GET/POST /all/japanese
│   ├── search.ts              # GET/POST /search
│   ├── search/english.ts      # GET/POST /search/english（/search と同じ）
│   ├── search/japanese.ts     # GET/POST /search/japanese
│   └── words/[word].ts        # GET/POST /words/:word
├── public/
│   ├── index.html             # ランディングページ
│   ├── _routes.json           # Functions を呼び出すパスの設定
│   ├── words.txt              # `npm run build` で生成（git 管理外）
│   └── kanji.txt              # `npm run build` で生成（git 管理外）
├── scripts/
│   └── build-kanji.mjs        # 辞書をダウンロードして data/kanji.txt を生成
├── NOTICE                     # サードパーティデータの著作権表示
├── wrangler.toml
├── package.json
└── tsconfig.json
```

## 開発

Node.js 22.12 以上が必要です（Wrangler 4.168.0 の要件）。インストールは不要で、スクリプトは Wrangler を `npx` 経由（4.168.0 に固定）で実行するため、プロジェクト内に `node_modules` は作られません。

```bash
npm run build         # data/words.txt, data/kanji.txt -> public/
npm run dev           # http://localhost:8788
npm run update:kanji  # 辞書を再取得して data/kanji.txt を再生成
```

`npm run build` は、検索に二分探索を使うため `data/words.txt` がソート済みで重複がないことを確認し、データファイルを `public/` にコピーします。Pages Functions は Wrangler が直接配信するため、バンドル手順はありません。

`npm run update:kanji` は合計約 1.3 GB の辞書をダウンロードします。`KANJI_SOURCES=/path/to/dir` を指定するとダウンロードしたファイルを保存し、次回以降に再利用します。ただし 7 日より古いファイルは取り直します（バージョンが固定されている UniDic・Open JTalk・SudachiDict のアーカイブを除く）。

`public/` に静的ファイルを追加したら、`public/_routes.json` の `exclude` にもそのパスを追加してください。追加しないと catch-all の Function が `404` を返します。

## 単語リスト

`data/words.txt` は 1 行 1 語の小文字の ASCII 順リストです。以下のソースを重複排除して統合しています。

- [SCOWL / GNU Aspell](https://github.com/en-wl/wordlist) の辞書語
- [WordNet 3.1](https://wordnet.princeton.edu/) の見出し語
- 1913 年版 Webster's Unabridged Dictionary を基にした [OPTED](https://www.mso.anu.edu.au/~ralph/OPTED/) の見出し語
- Grady Ward による [Moby Word Lists](https://www.gutenberg.org/ebooks/3201)
- Project Gutenberg のパブリックドメイン古典（King James 聖書、シェイクスピア、ベオウルフ、カンタベリー物語、イリアス、オデュッセイア、アエネーイス、神曲、アーサー王の死、失楽園など）

古典テキスト由来の語は、コーパス全体で 2 回以上出現するものだけを採用し、OCR ノイズを抑えつつ古語や固有名詞を残しています。

`public/words.txt` は `npm run build` で `data/words.txt` から生成され、Git 管理外です。リストを変更する場合は `data/words.txt` を編集してソートし直し（`LC_ALL=C sort -u`）、再ビルドして開発サーバーを再起動してください。

サードパーティの著作権表示は [NOTICE](./NOTICE) を参照してください。

## 漢字の単語リスト

`data/kanji.txt` は 1 行 1 語で、UTF-16 のコード単位順（JavaScript の標準のソート順）に並んでいます。`npm run update:kanji`（`scripts/build-kanji.mjs`、依存なし）が以下のソースをダウンロードし、見出し語を Unicode の NFC に正規化したうえで、漢字だけで書かれた語（CJK 統合漢字と 々・〇・〻。部首は除く）を取り出します。数字は各ソースに収録されている語数で、多くの語は複数のソースに含まれています。

辞書:

- Electronic Dictionary Research and Development Group（EDRDG）の [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) — 132,496 語。検索用の漢字表記（sK）は除外
- [Wiktionary](https://www.wiktionary.org/) の 18 言語版にある日本語の項目（[Kaikki.org](https://kaikki.org/) による抽出データ）— 日本語版 (74,448)、英語版 (44,966)、中国語版 (20,826)、韓国語版 (6,255)、ロシア語版 (5,244)、フランス語版 (5,209)、タイ語版 (3,454)、チェコ語版 (2,866)、ポーランド語版 (2,557)、クルド語版 (2,135)、ポルトガル語版 (1,815)、ベトナム語版 (1,772)、イタリア語版 (1,579)、マレー語版 (939)、オランダ語版 (732)、トルコ語版 (473)、ギリシャ語版 (412)、ドイツ語版 (161)
- [日本語 WordNet](https://bond-lab.github.io/wnja/) — 41,452 語
- [Wikidata の語彙素](https://www.wikidata.org/wiki/Wikidata:Lexicographical_data) — 15,733 語

形態素解析辞書・日本語入力辞書:

- ワークスアプリケーションズの [SudachiDict](https://github.com/WorksApplications/SudachiDict)（small・core・notcore）— 139,590 語
- Google のオープンソース日本語入力 [Mozc](https://github.com/google/mozc) の辞書 — 120,668 語
- UniDic コンソーシアムの [UniDic](https://clrd.ninjal.ac.jp/unidic/) 2.1.2 — 78,722 語
- [Open JTalk](https://open-jtalk.sourceforge.net/) 1.11 同梱の NAIST-jdic — 47,984 語
- 奈良先端科学技術大学院大学の [IPAdic](https://github.com/taku910/mecab/tree/master/mecab-ipadic) — 45,496 語
- Open JTalk 1.11 同梱の UniDic-CSJ — 43,844 語

固有名詞は、ソース側で区別されている場合はすべて除外しています（Wiktionary の固有名詞項目、Wikidata の固有名詞の語彙素、形態素解析辞書の固有名詞。形態素解析辞書だけで人名・地名が約 100 万件あります）。形態素解析辞書からは名詞・代名詞・形状詞・副詞・連体詞・接続詞・感動詞（接辞を除く）だけを採用し、Wiktionary の1文字の漢字項目と記号の項目も除外しています。

JMdict と Wiktionary が CC BY-SA 4.0 で提供されているため、`data/kanji.txt` も [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) で配布します。[EDRDG ライセンス](https://www.edrdg.org/edrdg/licence.html)はオンラインサービスにデータを最新に保つことを求めているため、定期的に（少なくとも月 1 回）`npm run update:kanji` を実行して再デプロイしてください。

## コントリビュート

Issue と Pull Request を歓迎します。単語リストを変更する場合は、Pull Request の前に `npm run build` を実行してください。

## ライセンス

コードは [MIT](./LICENSE) です。`data/kanji.txt` は [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) です（[漢字の単語リスト](#漢字の単語リスト)を参照）。サードパーティの著作権表示は [NOTICE](./NOTICE) にあります。

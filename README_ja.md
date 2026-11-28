# Word API

[English](./README.md) | **日本語**

670,741 語の英語単語リストからランダムな単語を返し、漢字で書かれた日本語の単語 227,101 語も検索できる、依存ライブラリ不要の小さな REST API です。[Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) 上で動作し、データベースも KV もバンドラも不要です。

**[デモ](https://word-api.pages.dev)** · [MIT ライセンス](./LICENSE)

```bash
curl https://word-api.pages.dev/word
# {"word":"isothermally"}
```

## 特徴

- **670,741 語**を静的テキストファイルから直接配信
- **漢字の単語 227,101 語**（快晴・鬱憤・憤怒など）を `/words/:kanji` で検索 — 読みと英語・日本語の意味を JMdict・日本語版 Wiktionary・SudachiDict・UniDic・IPAdic から統合。英単語リストとは別管理のため、`/word`・`/all`・`/search`・`/words.txt` には一切出ません
- **GET と POST** — パラメータはクエリ文字列でも JSON ボディでも指定可能
- **ストレージコストゼロ** — KV / D1 不使用。単語リストは静的アセットで、アイソレートごとにメモリへキャッシュ
- **CORS 対応** — 任意のブラウザオリジンから呼び出し可能
- **一貫した JSON エラー**と適切なステータスコード（`400` / `404` / `405`）

## エンドポイント

| メソッド | パス | 説明 |
|---|---|---|
| GET / POST | `/word` | ランダムな単語を1つ返す |
| GET / POST | `/word?count=N` | ランダムな単語を N 個（`1`〜`100`） |
| GET / POST | `/all?limit=100&offset=0` | 全単語をページネーション取得（`limit` は最大 1000、デフォルト 100） |
| GET / POST | `/search?q=app` | 単語検索（`mode=prefix\|contains\|suffix`、`limit` は最大 1000） |
| GET / POST | `/words/:word` | 単語がリストに存在するか確認 |
| GET / POST | `/words/:kanji` | 漢字のみで書かれた日本語の単語を検索（[漢字の単語検索](#漢字の単語検索)を参照） |
| GET | `/words.txt` | 生データ（1行1語） |
| GET | `/kanji/00.jsonl` … `/kanji/3f.jsonl` | 漢字の単語の生データ（64 分割、1行1 JSON オブジェクト） |
| GET | `/` | ランディングページ（ブラウザで試せます） |

`/words.txt`・`/kanji/*.jsonl`・`/` を除き、レスポンスはすべて JSON です。未対応メソッドは `405` を返します。

### 例

```bash
# ランダムな単語を1つ
curl https://word-api.pages.dev/word
# {"word":"freighting"}

# ランダムな単語を5つ
curl "https://word-api.pages.dev/word?count=5"
# {"words":["realist","trehalose","bew","cantare","quantometer"],"count":5}

# 全単語のページネーション
curl "https://word-api.pages.dev/all?limit=3&offset=0"
# {"words":["0day","0days","0x"],"count":3,"total":670741,"limit":3,"offset":0}

# 前方一致 / 部分一致 / 後方一致検索
curl "https://word-api.pages.dev/search?q=apple&limit=5"
# {"words":["apple","applebaum","applebee","applebees","appleberry"],"count":5,"query":"apple","mode":"prefix","limit":5}

curl "https://word-api.pages.dev/search?q=ing&mode=suffix&limit=3"
# {"words":["aahing","abalienating","abanding"],"count":3,"query":"ing","mode":"suffix","limit":3}

# 存在確認
curl https://word-api.pages.dev/words/apple
# {"word":"apple","exists":true,"length":5}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/zzzznotaword
# {"word":"zzzznotaword","exists":false} [404]

# 漢字の単語検索
curl https://word-api.pages.dev/words/快晴
# {"word":"快晴","exists":true,"type":"kanji","length":2,"readings":["かいせい"],"meanings":{"en":["clear weather; cloudless weather; good weather"],"ja":["雲がほとんどまたは全くない天気。気象観測では雲量1以下の天気をいう。"]},"sources":["jmdict","wiktionary","sudachi","unidic","ipadic"]}
```

### POST

クエリパラメータと同じ値を JSON ボディで渡せます。ボディの値がクエリより優先され、空ボディでも動作します。

```bash
curl -X POST https://word-api.pages.dev/word \
  -H 'content-type: application/json' -d '{"count":3}'
# {"words":["notaeums","chelodine","codd"],"count":3}

curl -X POST https://word-api.pages.dev/search \
  -H 'content-type: application/json' -d '{"q":"ing","mode":"suffix","limit":2}'

curl -X POST https://word-api.pages.dev/all \
  -H 'content-type: application/json' -d '{"limit":2,"offset":10}'
```

### 漢字の単語検索

`:word` が漢字（々を含む）だけで構成されている場合、`/words/:kanji` は英単語リストではなく漢字の単語データを検索します。パーセントエンコードされたパス（`/words/%E9%AC%B1%E6%86%A4`）や POST ボディ（`{"word":"憤怒"}`）も使えます。

```bash
curl https://word-api.pages.dev/words/鬱憤
# {"word":"鬱憤","exists":true,"type":"kanji","length":2,"readings":["うっぷん"],"meanings":{"en":["resentment; grudge; pent-up anger; frustration; bitterness"],"ja":["胸中に憤りを抱くこと、そのようにして積もった怒り。"]},"sources":["jmdict","wiktionary","sudachi","unidic","ipadic"]}

curl -X POST https://word-api.pages.dev/words/x \
  -H 'content-type: application/json' -d '{"word":"憤怒"}'
# {"word":"憤怒","exists":true,"type":"kanji","length":2,"readings":["ふんぬ","ふんど"],"meanings":{"en":["anger; rage; resentment; indignation; exasperation"],"ja":["ひどく怒ること。","七つの大罪の一つ。"]},"sources":["jmdict","wiktionary","sudachi","unidic","ipadic"]}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/汉字
# {"word":"汉字","exists":false,"type":"kanji"} [404]
```

| フィールド | 型 | 説明 |
|---|---|---|
| `type` | `"kanji"` | 漢字の単語検索の場合のみ付与 |
| `length` | number | 文字数 |
| `readings` | string[] | 読み（ひらがな。珈琲 → コーヒー のような外来語はカタカナ） |
| `meanings.en` | string[] | JMdict の英語の意味（語義ごとに1要素） |
| `meanings.ja` | string[] | 日本語版 Wiktionary の日本語の語釈 |
| `sources` | string[] | その単語を収録しているソース: `jmdict`・`wiktionary`・`sudachi`・`unidic`・`ipadic` |

食べる・お茶のように漢字と仮名が混ざった語は漢字の単語データに含まれず、英単語リストで検索されて `404` になります。

### エラー

| ステータス | ボディ | 原因 |
|---|---|---|
| `400` | `{"error":"count must be an integer between 1 and 100"}` | 範囲外または数値でないパラメータ |
| `400` | `{"error":"query parameter 'q' is required"}` | `q` なしの `/search` |
| `400` | `{"error":"invalid JSON body"}` | 不正な POST ボディ |
| `404` | `{"word":"...","exists":false}` | リストに存在しない単語 |
| `404` | `{"word":"...","exists":false,"type":"kanji"}` | 漢字の単語データに存在しない語 |
| `405` | `{"error":"method not allowed"}` | GET / POST / OPTIONS 以外 |

## 仕組み

- `data/words.txt`（約 6 MB、1行1語）をビルド時に `public/` へコピーし、静的アセットとして配信します。
- Functions はアイソレートごとに `env.ASSETS.fetch()` で一度だけ読み込み、パース済み配列をモジュールスコープに保持します。パースコストがかかるのはコールドスタート時のみです。
- 乱数は `crypto.getRandomValues()` とリジェクションサンプリングを使用（剰余の偏りなし）。
- `data/kanji/` には漢字の単語を 64 個の JSON Lines シャード（各約 550 KB）に分けて格納し、ビルド時に `public/kanji/` へコピーします。`/words/:kanji` は単語のハッシュ（FNV-1a）でシャードを決め、そのシャードだけをアイソレートごとに一度読み込んで `Map` に索引化します。コールドスタート時も軽く、2 回目以降の検索は O(1) です。
- データは読み取り専用のため、KV / D1 / R2 は不要です。

## プロジェクト構成

```
.
├── data/
│   ├── words.txt              # 元データ（670,741 行）
│   └── kanji/00–3f.jsonl      # 漢字の単語データ（227,101 語、scripts/build-kanji.mjs で生成）
├── functions/
│   ├── _lib/words.ts          # 共有: 読み込み/キャッシュ、JSON応答、CORS、乱数
│   ├── _lib/kanji.ts          # 漢字の単語シャードの読み込みと検索
│   ├── word.ts                # GET/POST /word
│   ├── all.ts                 # GET/POST /all
│   ├── search.ts              # GET/POST /search
│   └── words/[word].ts        # GET/POST /words/:word と /words/:kanji
├── public/
│   ├── index.html             # ランディングページ
│   ├── words.txt              # `npm run build` で生成（git 管理外）
│   └── kanji/                 # `npm run build` で生成（git 管理外）
├── scripts/
│   └── build-kanji.mjs        # 辞書をダウンロードして data/kanji/ を生成
├── NOTICE                     # サードパーティデータの著作権表示
├── wrangler.toml
├── package.json
└── tsconfig.json
```

## 開発

Node.js 18 以上が必要です。

```bash
npm install           # Wrangler をインストール
npm run build         # data/words.txt, data/kanji/ -> public/
npm run dev           # http://localhost:8788
npm run update:kanji  # 辞書を再取得して data/kanji/ を再生成
```

`npm run build` はデータファイルを `public/` にコピーするだけです。Pages Functions は Wrangler が直接配信するため、バンドル手順はありません。

`npm run update:kanji` は合計約 450 MB の辞書をダウンロードします。`KANJI_SOURCES=/path/to/dir` を指定するとダウンロードしたファイルを保存し、次回以降に再利用します。

## 単語リスト

`data/words.txt` は 1 行 1 語の小文字アルファベット順リストです。以下のソースを重複排除して統合しています。

- [SCOWL / GNU Aspell](https://github.com/en-wl/wordlist) の辞書語
- [WordNet 3.1](https://wordnet.princeton.edu/) の見出し語
- 1913 年版 Webster's Unabridged Dictionary を基にした [OPTED](https://www.mso.anu.edu.au/~ralph/OPTED/) の見出し語
- Grady Ward による [Moby Word Lists](https://www.gutenberg.org/ebooks/3201)
- Project Gutenberg のパブリックドメイン古典（King James 聖書、シェイクスピア、ベオウルフ、カンタベリー物語、イリアス、オデュッセイア、アエネーイス、神曲、アーサー王の死、失楽園など）

古典テキスト由来の語は、コーパス全体で 2 回以上出現するものだけを採用し、OCR ノイズを抑えつつ古語や固有名詞を残しています。

`public/words.txt` は `npm run build` で `data/words.txt` から生成され、Git 管理外です。リストを変更する場合は `data/words.txt` を編集して再ビルドし、開発サーバーを再起動してください。

サードパーティの著作権表示は [NOTICE](./NOTICE) を参照してください。

## 漢字の単語データ

`data/kanji/*.jsonl` は 1 行 1 JSON オブジェクトです。各単語は `FNV-1a(単語) % 64` 番のシャードに入り、シャード内はソート済みです。ファイルでは空のフィールドを省略しており、API が `[]` で補います。`npm run update:kanji`（`scripts/build-kanji.mjs`、依存なし）が以下の辞書をダウンロードし、漢字のみで書かれた語をすべて取り出します。

- Electronic Dictionary Research and Development Group（EDRDG）の [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) — 132,500 語（読み・英語の意味）。検索用の漢字表記（sK）は除外
- [日本語版 Wiktionary](https://ja.wiktionary.org/)（[Kaikki.org](https://kaikki.org/jawiktionary/) による抽出データ）— 80,454 語（読み・日本語の語釈）
- ワークスアプリケーションズの [SudachiDict](https://github.com/WorksApplications/SudachiDict)（small・core・notcore）— 139,638 語
- UniDic コンソーシアムの [UniDic](https://clrd.ninjal.ac.jp/unidic/) 2.1.2 — 78,770 語
- 奈良先端科学技術大学院大学の [IPAdic](https://github.com/taku910/mecab/tree/master/mecab-ipadic) — 45,496 語

形態素解析辞書（SudachiDict・UniDic・IPAdic）には人名・地名が約 100 万件含まれるため、これらからは一般語彙（名詞・代名詞・形状詞・副詞・連体詞・接続詞・感動詞。固有名詞と接辞は除く）だけを採用しています。読みは全ソースを統合し、JMdict と Wiktionary の表記を優先、形態素解析辞書のカタカナの読みはひらがなに変換しています。

JMdict と Wiktionary が CC BY-SA 4.0 で提供されているため、`data/kanji/` も [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) で配布します。[EDRDG ライセンス](https://www.edrdg.org/edrdg/licence.html)はオンラインサービスにデータを最新に保つことを求めているため、定期的に（少なくとも月 1 回）`npm run update:kanji` を実行して再デプロイしてください。

## コントリビュート

Issue と Pull Request を歓迎します。単語リストを変更する場合は、Pull Request の前に `npm run build` を実行してください。

## ライセンス

コードは [MIT](./LICENSE) です。`data/kanji/` は [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) です（[漢字の単語データ](#漢字の単語データ)を参照）。サードパーティの著作権表示は [NOTICE](./NOTICE) にあります。

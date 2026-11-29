# Word API

[English](./README.md) | **日本語**

670,741 語の英語単語リストと、漢字で書かれた日本語の単語 290,650 語のリストから単語を返す、依存ライブラリ不要の小さな REST API です。[Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) 上で動作し、データベースも KV もバンドラも不要です。

**[デモ](https://word-api.pages.dev)** · [MIT ライセンス](./LICENSE)

```bash
curl https://word-api.pages.dev/word
# {"word":"isothermally"}
```

## 特徴

- **670,741 語**を静的テキストファイルから直接配信
- **漢字の単語 290,650 語**（快晴・鬱憤・憤怒など）— `/words/:kanji` で検索、`/random/japanese` でランダム取得。読みと英語・日本語の意味を 27 のソース（JMdict・18 言語版の Wiktionary・日本語 WordNet・Wikidata・SudachiDict・Mozc・UniDic・NAIST-jdic・IPAdic・UniDic-CSJ）から統合。英単語リストとは別管理のため、`/word`・`/all`・`/search`・`/words.txt` には一切出ません
- **GET と POST** — パラメータはクエリ文字列でも JSON ボディでも指定可能
- **ストレージコストゼロ** — KV / D1 不使用。単語リストは静的アセットで、アイソレートごとにメモリへキャッシュ
- **CORS 対応** — 任意のブラウザオリジンから呼び出し可能
- **一貫した JSON エラー**と適切なステータスコード（`400` / `404` / `405`）

## エンドポイント

| メソッド | パス | 説明 |
|---|---|---|
| GET / POST | `/word` | ランダムな単語を1つ返す |
| GET / POST | `/word?count=N` | ランダムな単語を N 個（`1`〜`100`） |
| GET / POST | `/random/english` | `/word` と同じ（`count` も指定可） |
| GET / POST | `/random/japanese` | 漢字の単語をランダムに1つ、`?count=N` で N 個（`1`〜`100`）（[漢字の単語のランダム取得](#漢字の単語のランダム取得)を参照） |
| GET / POST | `/all?limit=100&offset=0` | 全単語をページネーション取得（`limit` は最大 1000、デフォルト 100） |
| GET / POST | `/search?q=app` | 単語検索（`mode=prefix\|contains\|suffix`、`limit` は最大 1000） |
| GET / POST | `/words/:word` | 単語がリストに存在するか確認 |
| GET / POST | `/words/:kanji` | 漢字のみで書かれた日本語の単語を検索（[漢字の単語検索](#漢字の単語検索)を参照） |
| GET | `/words.txt` | 生データ（1行1語） |
| GET | `/kanji/00.jsonl` … `/kanji/7f.jsonl` | 漢字の単語の生データ（128 分割、1行1 JSON オブジェクト） |
| GET | `/kanji/index.json` | 総語数とシャードごとの語数 |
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
# {"word":"快晴","exists":true,"type":"kanji","length":2,"readings":["かいせい"],"meanings":{"en":["clear weather; cloudless weather; good weather"],"ja":["雲がほとんどまたは全くない天気。気象観測では雲量1以下の天気をいう。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","sudachi","unidic","naist-jdic","ipadic","mozc"]}

# 漢字の単語をランダムに1つ
curl https://word-api.pages.dev/random/japanese
# {"word":"空中写真","type":"kanji","length":4,"readings":["くうちゅうしゃしん"],"meanings":{"en":["aerial photograph"],"ja":["飛行している航空機などから撮影した写真。航空写真。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","mozc"]}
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
# {"word":"鬱憤","exists":true,"type":"kanji","length":2,"readings":["うっぷん"],"meanings":{"en":["resentment; grudge; pent-up anger; frustration; bitterness"],"ja":["胸中に憤りを抱くこと、そのようにして積もった怒り。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","sudachi","unidic","naist-jdic","ipadic","mozc"]}

curl -X POST https://word-api.pages.dev/words/x \
  -H 'content-type: application/json' -d '{"word":"憤怒"}'
# {"word":"憤怒","exists":true,"type":"kanji","length":2,"readings":["ふんぬ","ふんど"],"meanings":{"en":["anger; rage; resentment; indignation; exasperation"],"ja":["ひどく怒ること。","七つの大罪の一つ。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","wiktionary-zh","wiktionary-fr","wiktionary-ko","wiktionary-ku","sudachi","unidic","naist-jdic","ipadic","mozc"]}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/汉字
# {"word":"汉字","exists":false,"type":"kanji"} [404]
```

| フィールド | 型 | 説明 |
|---|---|---|
| `type` | `"kanji"` | 漢字の単語検索の場合のみ付与 |
| `length` | number | 文字数 |
| `readings` | string[] | 読み（ひらがな。珈琲 → コーヒー のような外来語はカタカナ） |
| `meanings.en` | string[] | JMdict の英語の意味（語義ごとに1要素）。なければ英語版 Wiktionary、次に Wikidata |
| `meanings.ja` | string[] | 日本語版 Wiktionary の日本語の語釈。なければ日本語 WordNet、次に Wikidata |
| `sources` | string[] | その単語を収録しているソース（例: `jmdict`・`wiktionary-ja`・`wordnet`・`mozc`。[漢字の単語データ](#漢字の単語データ)を参照） |

食べる・お茶のように漢字と仮名が混ざった語は漢字の単語データに含まれず、英単語リストで検索されて `404` になります。

### 漢字の単語のランダム取得

`/random/japanese` は漢字の単語データからランダムに1語を、検索結果と同じ形式（`exists` なし）で返します。`count`（`1`〜`100`）で複数取得でき、GET と POST の使い方は `/word` と同じです。`/random/english` は `/word` の別名で、英語と日本語のどちらも `/random/` 以下で取得できます。

```bash
curl https://word-api.pages.dev/random/japanese
# {"word":"緑青","type":"kanji","length":2,"readings":["ろくしょう","りょくしょう"],"meanings":{"en":["verdigris; green rust; copper rust"],"ja":["銅やその合金が酸化により生じる緑色の錆。銅青。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","wiktionary-th","sudachi","unidic","naist-jdic","ipadic","mozc"]}

curl "https://word-api.pages.dev/random/japanese?count=2"
# {"words":[{"word":"事務局案","type":"kanji","length":4,"readings":["じむきょくあん"],"meanings":{"en":[],"ja":[]},"sources":["mozc"]},{"word":"妙算","type":"kanji","length":2,"readings":["みょうさん"],"meanings":{"en":[],"ja":[]},"sources":["unidic-csj"]}],"count":2}

curl https://word-api.pages.dev/random/english
# {"word":"biglaw"}
```

どの単語も同じ確率で選ばれます。1回のレスポンスに含まれる単語は重複せず同じシャードから選ばれるため、`count=100` でも読み込むシャードは1つだけです。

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
- `data/kanji/` には漢字の単語を 128 個の JSON Lines シャード（各約 350 KB）に分けて格納し、シャードごとの語数を記録した `index.json` と一緒にビルド時に `public/kanji/` へコピーします。`/words/:kanji` は単語のハッシュ（FNV-1a）でシャードを決め、そのシャードだけをアイソレートごとに一度読み込んで `Map` に索引化します。コールドスタート時も軽く、2 回目以降の検索は O(1) です。`/random/japanese` は `index.json` を使って全シャードから一様にランダムな位置を選び、その位置を含むシャードだけを読み込みます。
- データは読み取り専用のため、KV / D1 / R2 は不要です。

## プロジェクト構成

```
.
├── data/
│   ├── words.txt              # 元データ（670,741 行）
│   └── kanji/                 # 漢字の単語データ（290,650 語。00–7f.jsonl と index.json、scripts/build-kanji.mjs で生成）
├── functions/
│   ├── _lib/words.ts          # 共有: 読み込み/キャッシュ、JSON応答、CORS、乱数
│   ├── _lib/kanji.ts          # 漢字の単語シャードの読み込み・検索・ランダム選択
│   ├── word.ts                # GET/POST /word
│   ├── all.ts                 # GET/POST /all
│   ├── search.ts              # GET/POST /search
│   ├── random/english.ts      # GET/POST /random/english（/word と同じ）
│   ├── random/japanese.ts     # GET/POST /random/japanese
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

`npm run update:kanji` は合計約 1.3 GB の辞書をダウンロードします。`KANJI_SOURCES=/path/to/dir` を指定するとダウンロードしたファイルを保存し、次回以降に再利用します。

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

`data/kanji/*.jsonl` は 1 行 1 JSON オブジェクトです。各単語は `FNV-1a(単語) % 128` 番のシャードに入り、シャード内はソート済みです。`data/kanji/index.json` には総語数とシャードごとの語数が入っています。ファイルでは空のフィールドを省略しており、API が `[]` で補います。`npm run update:kanji`（`scripts/build-kanji.mjs`、依存なし）が以下のソースをダウンロードし、漢字のみで書かれた語をすべて取り出します。数字は各ソースに収録されている語数で、多くの語は複数のソースに含まれています。

読みと意味を持つ辞書:

- Electronic Dictionary Research and Development Group（EDRDG）の [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) — 132,500 語（読み・英語の意味）。検索用の漢字表記（sK）は除外
- [Wiktionary](https://www.wiktionary.org/) の 18 言語版にある日本語の項目（[Kaikki.org](https://kaikki.org/) による抽出データ）— 日本語版 (74,448)、英語版 (44,966)、中国語版 (20,826)、韓国語版 (6,255)、ロシア語版 (5,245)、フランス語版 (5,209)、タイ語版 (3,454)、チェコ語版 (2,866)、ポーランド語版 (2,557)、クルド語版 (2,135)、ポルトガル語版 (1,815)、ベトナム語版 (1,772)、イタリア語版 (1,579)、マレー語版 (939)、オランダ語版 (732)、トルコ語版 (473)、ギリシャ語版 (412)、ドイツ語版 (161)。読みは全言語版から、語釈は日本語版から、英語の意味は英語版から採用
- [日本語 WordNet](https://bond-lab.github.io/wnja/) — 41,452 語（読み・日本語の定義文）
- [Wikidata の語彙素](https://www.wikidata.org/wiki/Wikidata:Lexicographical_data) — 15,733 語（読み・英語/日本語の語義）

読みを持つ形態素解析辞書・日本語入力辞書:

- ワークスアプリケーションズの [SudachiDict](https://github.com/WorksApplications/SudachiDict)（small・core・notcore）— 139,638 語
- Google のオープンソース日本語入力 [Mozc](https://github.com/google/mozc) の辞書 — 120,668 語
- UniDic コンソーシアムの [UniDic](https://clrd.ninjal.ac.jp/unidic/) 2.1.2 — 78,770 語
- [Open JTalk](https://open-jtalk.sourceforge.net/) 1.11 同梱の NAIST-jdic — 47,984 語
- 奈良先端科学技術大学院大学の [IPAdic](https://github.com/taku910/mecab/tree/master/mecab-ipadic) — 45,496 語
- Open JTalk 1.11 同梱の UniDic-CSJ — 43,855 語

固有名詞は、ソース側で区別されている場合はすべて除外しています（Wiktionary の固有名詞項目、Wikidata の固有名詞の語彙素、形態素解析辞書の固有名詞。形態素解析辞書だけで人名・地名が約 100 万件あります）。形態素解析辞書からは名詞・代名詞・形状詞・副詞・連体詞・接続詞・感動詞（接辞を除く）だけを採用し、Wiktionary の1文字の漢字項目と記号の項目も除外しています。

読みは全ソースを統合し、JMdict と Wiktionary の表記を優先、それ以外のソースのカタカナの読みはひらがなに変換しています。意味は、英語は JMdict → 英語版 Wiktionary → Wikidata、日本語は日本語版 Wiktionary → 日本語 WordNet → Wikidata の順で、最初に意味を持っていたソースのものを使います。

JMdict と Wiktionary が CC BY-SA 4.0 で提供されているため、`data/kanji/` も [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) で配布します。[EDRDG ライセンス](https://www.edrdg.org/edrdg/licence.html)はオンラインサービスにデータを最新に保つことを求めているため、定期的に（少なくとも月 1 回）`npm run update:kanji` を実行して再デプロイしてください。

## コントリビュート

Issue と Pull Request を歓迎します。単語リストを変更する場合は、Pull Request の前に `npm run build` を実行してください。

## ライセンス

コードは [MIT](./LICENSE) です。`data/kanji/` は [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) です（[漢字の単語データ](#漢字の単語データ)を参照）。サードパーティの著作権表示は [NOTICE](./NOTICE) にあります。

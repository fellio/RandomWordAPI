# Word API

**English** | [日本語](./README_ja.md)

A tiny, dependency-free REST API that serves random words from a 670,741-word English list and looks up 227,101 Japanese words written in kanji. Runs on [Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) — no database, no KV, no bundler.

**[Live demo](https://word-api.pages.dev)** · [MIT License](./LICENSE)

```bash
curl https://word-api.pages.dev/word
# {"word":"isothermally"}
```

## Features

- **670,741 words** served straight from a static text file
- **227,101 Japanese kanji words** such as 快晴, 鬱憤 and 憤怒 via `/words/:kanji` — readings plus English and Japanese meanings, merged from JMdict, Japanese Wiktionary, SudachiDict, UniDic and IPAdic. They are kept out of the English list, so they never appear in `/word`, `/all`, `/search` or `/words.txt`
- **GET and POST** — pass parameters in the query string or a JSON body
- **Zero storage cost** — no KV/D1; the word list is a static asset, cached in memory per isolate
- **CORS enabled** — callable from any browser origin
- **Consistent JSON errors** with proper status codes (`400`, `404`, `405`)

## Endpoints

| Method | Path | Description |
|---|---|---|
| GET / POST | `/word` | One random word |
| GET / POST | `/word?count=N` | N random words (`1`–`100`) |
| GET / POST | `/all?limit=100&offset=0` | Paginated list of all words (`limit` ≤ 1000, default 100) |
| GET / POST | `/search?q=app` | Search words (`mode=prefix\|contains\|suffix`, `limit` ≤ 1000) |
| GET / POST | `/words/:word` | Check whether a word exists |
| GET / POST | `/words/:kanji` | Look up a Japanese word written only in kanji (see [Kanji word lookup](#kanji-word-lookup)) |
| GET | `/words.txt` | Raw data, one word per line |
| GET | `/kanji/00.jsonl` … `/kanji/3f.jsonl` | Raw kanji-word data in 64 shards, one JSON object per line |
| GET | `/` | Landing page with a live demo |

Every response is JSON (except `/words.txt`, `/kanji/*.jsonl` and `/`). Unsupported methods return `405`.

### Examples

```bash
# One random word
curl https://word-api.pages.dev/word
# {"word":"freighting"}

# Five random words
curl "https://word-api.pages.dev/word?count=5"
# {"words":["realist","trehalose","bew","cantare","quantometer"],"count":5}

# Paginate the whole list
curl "https://word-api.pages.dev/all?limit=3&offset=0"
# {"words":["0day","0days","0x"],"count":3,"total":670741,"limit":3,"offset":0}

# Prefix / substring / suffix search
curl "https://word-api.pages.dev/search?q=apple&limit=5"
# {"words":["apple","applebaum","applebee","applebees","appleberry"],"count":5,"query":"apple","mode":"prefix","limit":5}

curl "https://word-api.pages.dev/search?q=ing&mode=suffix&limit=3"
# {"words":["aahing","abalienating","abanding"],"count":3,"query":"ing","mode":"suffix","limit":3}

# Existence check
curl https://word-api.pages.dev/words/apple
# {"word":"apple","exists":true,"length":5}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/zzzznotaword
# {"word":"zzzznotaword","exists":false} [404]

# Kanji word lookup
curl https://word-api.pages.dev/words/快晴
# {"word":"快晴","exists":true,"type":"kanji","length":2,"readings":["かいせい"],"meanings":{"en":["clear weather; cloudless weather; good weather"],"ja":["雲がほとんどまたは全くない天気。気象観測では雲量1以下の天気をいう。"]},"sources":["jmdict","wiktionary","sudachi","unidic","ipadic"]}
```

### POST

Send the same parameters as a JSON body. Body values take precedence over the query string; an empty body is fine.

```bash
curl -X POST https://word-api.pages.dev/word \
  -H 'content-type: application/json' -d '{"count":3}'
# {"words":["notaeums","chelodine","codd"],"count":3}

curl -X POST https://word-api.pages.dev/search \
  -H 'content-type: application/json' -d '{"q":"ing","mode":"suffix","limit":2}'

curl -X POST https://word-api.pages.dev/all \
  -H 'content-type: application/json' -d '{"limit":2,"offset":10}'
```

### Kanji word lookup

When `:word` consists only of kanji (Han characters, including 々), `/words/:kanji` looks it up in the Japanese kanji-word data instead of the English list. Percent-encoded paths (`/words/%E9%AC%B1%E6%86%A4`) and POST bodies (`{"word":"憤怒"}`) work as well.

```bash
curl https://word-api.pages.dev/words/鬱憤
# {"word":"鬱憤","exists":true,"type":"kanji","length":2,"readings":["うっぷん"],"meanings":{"en":["resentment; grudge; pent-up anger; frustration; bitterness"],"ja":["胸中に憤りを抱くこと、そのようにして積もった怒り。"]},"sources":["jmdict","wiktionary","sudachi","unidic","ipadic"]}

curl -X POST https://word-api.pages.dev/words/x \
  -H 'content-type: application/json' -d '{"word":"憤怒"}'
# {"word":"憤怒","exists":true,"type":"kanji","length":2,"readings":["ふんぬ","ふんど"],"meanings":{"en":["anger; rage; resentment; indignation; exasperation"],"ja":["ひどく怒ること。","七つの大罪の一つ。"]},"sources":["jmdict","wiktionary","sudachi","unidic","ipadic"]}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/汉字
# {"word":"汉字","exists":false,"type":"kanji"} [404]
```

| Field | Type | Description |
|---|---|---|
| `type` | `"kanji"` | Present only on kanji-word lookups |
| `length` | number | Number of characters |
| `readings` | string[] | Readings in kana (hiragana, or katakana for loanwords such as 珈琲 → コーヒー) |
| `meanings.en` | string[] | English meanings from JMdict, one string per sense |
| `meanings.ja` | string[] | Japanese definitions from Japanese Wiktionary |
| `sources` | string[] | Sources that list the word: `jmdict`, `wiktionary`, `sudachi`, `unidic`, `ipadic` |

Words that mix kanji and kana, such as 食べる or お茶, are not part of the kanji-word data; they are looked up in the English list and return `404`.

### Errors

| Status | Body | Cause |
|---|---|---|
| `400` | `{"error":"count must be an integer between 1 and 100"}` | Out-of-range or non-numeric parameter |
| `400` | `{"error":"query parameter 'q' is required"}` | `/search` without `q` |
| `400` | `{"error":"invalid JSON body"}` | Malformed POST body |
| `404` | `{"word":"...","exists":false}` | Word not in the list |
| `404` | `{"word":"...","exists":false,"type":"kanji"}` | Kanji word not in the kanji-word data |
| `405` | `{"error":"method not allowed"}` | Anything other than GET / POST / OPTIONS |

## How it works

- `data/words.txt` (~6 MB, one word per line) is copied to `public/` at build time and served as a static asset.
- The Functions load it once per isolate via `env.ASSETS.fetch()` and keep the parsed array in module scope, so only cold starts pay the parse cost.
- Random selection uses `crypto.getRandomValues()` with rejection sampling (no modulo bias).
- `data/kanji/` holds the kanji words in 64 JSON Lines shards (~550 KB each), copied to `public/kanji/` at build time. `/words/:kanji` hashes the word (FNV-1a) to pick a shard, loads only that shard once per isolate and indexes it in a `Map`, so cold lookups stay cheap and warm lookups are O(1).
- The data is read-only, so no KV, D1, or R2 is involved.

## Project structure

```
.
├── data/
│   ├── words.txt              # Source word list (670,741 lines)
│   └── kanji/00–3f.jsonl      # Kanji-word data (227,101 words), generated by scripts/build-kanji.mjs
├── functions/
│   ├── _lib/words.ts          # Shared: loading/cache, JSON responses, CORS, RNG
│   ├── _lib/kanji.ts          # Kanji-word shard loading and lookup
│   ├── word.ts                # GET/POST /word
│   ├── all.ts                 # GET/POST /all
│   ├── search.ts              # GET/POST /search
│   └── words/[word].ts        # GET/POST /words/:word and /words/:kanji
├── public/
│   ├── index.html             # Landing page
│   ├── words.txt              # Generated by `npm run build` (git-ignored)
│   └── kanji/                 # Generated by `npm run build` (git-ignored)
├── scripts/
│   └── build-kanji.mjs        # Downloads the dictionaries and builds data/kanji/
├── NOTICE                     # Third-party data notices
├── wrangler.toml
├── package.json
└── tsconfig.json
```

## Development

Requires Node.js 18+.

```bash
npm install           # install Wrangler
npm run build         # data/words.txt, data/kanji/ -> public/
npm run dev           # http://localhost:8788
npm run update:kanji  # re-download the dictionaries and regenerate data/kanji/
```

`npm run build` only copies the data files into `public/`; Pages Functions are served directly by Wrangler, so there is no bundling step.

`npm run update:kanji` downloads about 450 MB of dictionaries. Set `KANJI_SOURCES=/path/to/dir` to keep the downloads and reuse them on the next run.

## Word list

`data/words.txt` contains one lowercase word per line, sorted alphabetically. It is a de-duplicated merge of:

- [SCOWL / GNU Aspell](https://github.com/en-wl/wordlist) dictionary entries
- [WordNet 3.1](https://wordnet.princeton.edu/) lemma data
- [OPTED](https://www.mso.anu.edu.au/~ralph/OPTED/) headwords from the 1913 Webster's Unabridged Dictionary
- [Moby Word Lists](https://www.gutenberg.org/ebooks/3201) by Grady Ward
- Public-domain Project Gutenberg classics, including the King James Bible, Shakespeare, Beowulf, the Canterbury Tales, the Iliad, the Odyssey, the Aeneid, the Divine Comedy, Le Morte d'Arthur, and Paradise Lost

Classic-text words are kept only when they occur at least twice across the corpus, which filters out most OCR noise while preserving archaic vocabulary and proper nouns.

`public/words.txt` is generated from `data/words.txt` by `npm run build` and is not tracked in Git. To change the list, edit `data/words.txt`, rebuild, and restart the dev server.

See [NOTICE](./NOTICE) for third-party copyright notices.

## Kanji word data

`data/kanji/*.jsonl` contains one JSON object per line. Each word is stored in shard `FNV-1a(word) % 64` and the lines in a shard are sorted. Empty fields are omitted in the files; the API fills them in with `[]`. `npm run update:kanji` (`scripts/build-kanji.mjs`, no dependencies) downloads the dictionaries below and keeps every word written only in kanji:

- [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the Electronic Dictionary Research and Development Group (EDRDG) — 132,500 words, with readings and English meanings. Search-only kanji forms are skipped.
- [Japanese Wiktionary](https://ja.wiktionary.org/), extracted by [Kaikki.org](https://kaikki.org/jawiktionary/) — 80,454 words, with readings and Japanese definitions
- [SudachiDict](https://github.com/WorksApplications/SudachiDict) by Works Applications (small, core and notcore) — 139,638 words
- [UniDic](https://clrd.ninjal.ac.jp/unidic/) 2.1.2 by the UniDic Consortium — 78,770 words
- [IPAdic](https://github.com/taku910/mecab/tree/master/mecab-ipadic) by NAIST — 45,496 words

The morphological dictionaries (SudachiDict, UniDic and IPAdic) also contain about a million person and place names, so only general vocabulary is taken from them: nouns, pronouns, adjectival nouns, adverbs, adnominals, conjunctions and interjections, excluding proper nouns and affixes. Readings are merged across all sources; JMdict and Wiktionary spellings come first, and katakana readings from the morphological dictionaries are converted to hiragana.

Because JMdict and Wiktionary are licensed under CC BY-SA 4.0, `data/kanji/` is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The [EDRDG licence](https://www.edrdg.org/edrdg/licence.html) requires online services to keep the data current, so rerun `npm run update:kanji` and redeploy regularly (at least monthly).

## Contributing

Issues and pull requests are welcome. If you change the word list, run `npm run build` before opening a pull request.

## License

Code is [MIT](./LICENSE). `data/kanji/` is [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (see [Kanji word data](#kanji-word-data)). Third-party notices are in [NOTICE](./NOTICE).

# Word API

**English** | [日本語](./README_ja.md)

A tiny, dependency-free REST API that serves random words from a 670,741-word English list and a 290,650-word list of Japanese words written in kanji. Runs on [Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) — no database, no KV, no bundler.

**[Live demo](https://word-api.pages.dev)** · [MIT License](./LICENSE)

```bash
curl https://word-api.pages.dev/word
# {"word":"isothermally"}
```

## Features

- **670,741 words** served straight from a static text file
- **290,650 Japanese kanji words** such as 快晴, 鬱憤 and 憤怒 — look them up with `/words/:kanji` or draw random ones with `/random/japanese`. Each comes with readings and English/Japanese meanings, merged from 27 sources: JMdict, Wiktionary in 18 languages, Japanese WordNet, Wikidata, SudachiDict, Mozc, UniDic, NAIST-jdic, IPAdic and UniDic-CSJ. They are kept out of the English list, so they never appear in `/word`, `/all`, `/search` or `/words.txt`
- **GET and POST** — pass parameters in the query string or a JSON body
- **Zero storage cost** — no KV/D1; the word list is a static asset, cached in memory per isolate
- **CORS enabled** — callable from any browser origin
- **Consistent JSON errors** with proper status codes (`400`, `404`, `405`)

## Endpoints

| Method | Path | Description |
|---|---|---|
| GET / POST | `/word` | One random word |
| GET / POST | `/word?count=N` | N random words (`1`–`100`) |
| GET / POST | `/random/english` | Same as `/word` (also accepts `count`) |
| GET / POST | `/random/japanese` | One random Japanese kanji word, or N with `?count=N` (`1`–`100`) (see [Random Japanese words](#random-japanese-words)) |
| GET / POST | `/all?limit=100&offset=0` | Paginated list of all words (`limit` ≤ 1000, default 100) |
| GET / POST | `/search?q=app` | Search words (`mode=prefix\|contains\|suffix`, `limit` ≤ 1000) |
| GET / POST | `/words/:word` | Check whether a word exists |
| GET / POST | `/words/:kanji` | Look up a Japanese word written only in kanji (see [Kanji word lookup](#kanji-word-lookup)) |
| GET | `/words.txt` | Raw data, one word per line |
| GET | `/kanji/00.jsonl` … `/kanji/7f.jsonl` | Raw kanji-word data in 128 shards, one JSON object per line |
| GET | `/kanji/index.json` | Total word count and the number of words in each shard |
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
# {"word":"快晴","exists":true,"type":"kanji","length":2,"readings":["かいせい"],"meanings":{"en":["clear weather; cloudless weather; good weather"],"ja":["雲がほとんどまたは全くない天気。気象観測では雲量1以下の天気をいう。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","sudachi","unidic","naist-jdic","ipadic","mozc"]}

# Random Japanese word
curl https://word-api.pages.dev/random/japanese
# {"word":"空中写真","type":"kanji","length":4,"readings":["くうちゅうしゃしん"],"meanings":{"en":["aerial photograph"],"ja":["飛行している航空機などから撮影した写真。航空写真。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","mozc"]}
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
# {"word":"鬱憤","exists":true,"type":"kanji","length":2,"readings":["うっぷん"],"meanings":{"en":["resentment; grudge; pent-up anger; frustration; bitterness"],"ja":["胸中に憤りを抱くこと、そのようにして積もった怒り。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","sudachi","unidic","naist-jdic","ipadic","mozc"]}

curl -X POST https://word-api.pages.dev/words/x \
  -H 'content-type: application/json' -d '{"word":"憤怒"}'
# {"word":"憤怒","exists":true,"type":"kanji","length":2,"readings":["ふんぬ","ふんど"],"meanings":{"en":["anger; rage; resentment; indignation; exasperation"],"ja":["ひどく怒ること。","七つの大罪の一つ。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","wiktionary-zh","wiktionary-fr","wiktionary-ko","wiktionary-ku","sudachi","unidic","naist-jdic","ipadic","mozc"]}

curl -w " [%{http_code}]\n" https://word-api.pages.dev/words/汉字
# {"word":"汉字","exists":false,"type":"kanji"} [404]
```

| Field | Type | Description |
|---|---|---|
| `type` | `"kanji"` | Present only on kanji-word lookups |
| `length` | number | Number of characters |
| `readings` | string[] | Readings in kana (hiragana, or katakana for loanwords such as 珈琲 → コーヒー) |
| `meanings.en` | string[] | English meanings from JMdict, one string per sense; falls back to English Wiktionary, then Wikidata |
| `meanings.ja` | string[] | Japanese definitions from Japanese Wiktionary; falls back to Japanese WordNet, then Wikidata |
| `sources` | string[] | Sources that list the word, e.g. `jmdict`, `wiktionary-ja`, `wordnet`, `mozc` (see [Kanji word data](#kanji-word-data)) |

Words that mix kanji and kana, such as 食べる or お茶, are not part of the kanji-word data; they are looked up in the English list and return `404`.

### Random Japanese words

`/random/japanese` returns a random word from the kanji-word data in the same shape as a lookup, without `exists`. Pass `count` (`1`–`100`) for several words; GET and POST work the same way as `/word`. `/random/english` is an alias of `/word`, so both languages are also available under `/random/`.

```bash
curl https://word-api.pages.dev/random/japanese
# {"word":"緑青","type":"kanji","length":2,"readings":["ろくしょう","りょくしょう"],"meanings":{"en":["verdigris; green rust; copper rust"],"ja":["銅やその合金が酸化により生じる緑色の錆。銅青。"]},"sources":["jmdict","wiktionary-ja","wiktionary-en","wordnet","wikidata","wiktionary-th","sudachi","unidic","naist-jdic","ipadic","mozc"]}

curl "https://word-api.pages.dev/random/japanese?count=2"
# {"words":[{"word":"事務局案","type":"kanji","length":4,"readings":["じむきょくあん"],"meanings":{"en":[],"ja":[]},"sources":["mozc"]},{"word":"妙算","type":"kanji","length":2,"readings":["みょうさん"],"meanings":{"en":[],"ja":[]},"sources":["unidic-csj"]}],"count":2}

curl https://word-api.pages.dev/random/english
# {"word":"biglaw"}
```

Every word is equally likely to be picked. The words in one response are distinct and come from the same shard, so even `count=100` loads only one shard.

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
- `data/kanji/` holds the kanji words in 128 JSON Lines shards (~350 KB each) plus `index.json` with the number of words in each shard, all copied to `public/kanji/` at build time. `/words/:kanji` hashes the word (FNV-1a) to pick a shard, loads only that shard once per isolate and indexes it in a `Map`, so cold lookups stay cheap and warm lookups are O(1). `/random/japanese` uses `index.json` to pick a uniformly random position across all shards and loads only the shard it falls in.
- The data is read-only, so no KV, D1, or R2 is involved.

## Project structure

```
.
├── data/
│   ├── words.txt              # Source word list (670,741 lines)
│   └── kanji/                 # Kanji-word data (290,650 words): 00–7f.jsonl and index.json, generated by scripts/build-kanji.mjs
├── functions/
│   ├── _lib/words.ts          # Shared: loading/cache, JSON responses, CORS, RNG
│   ├── _lib/kanji.ts          # Kanji-word shard loading, lookup and random selection
│   ├── word.ts                # GET/POST /word
│   ├── all.ts                 # GET/POST /all
│   ├── search.ts              # GET/POST /search
│   ├── random/english.ts      # GET/POST /random/english (same as /word)
│   ├── random/japanese.ts     # GET/POST /random/japanese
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

`npm run update:kanji` downloads about 1.3 GB of dictionaries. Set `KANJI_SOURCES=/path/to/dir` to keep the downloads and reuse them on the next run.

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

`data/kanji/*.jsonl` contains one JSON object per line. Each word is stored in shard `FNV-1a(word) % 128` and the lines in a shard are sorted; `data/kanji/index.json` holds the total and the number of words in each shard. Empty fields are omitted in the files; the API fills them in with `[]`. `npm run update:kanji` (`scripts/build-kanji.mjs`, no dependencies) downloads the sources below and keeps every word written only in kanji. The numbers are how many words each source lists; most words appear in several sources.

Dictionaries with readings and meanings:

- [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the Electronic Dictionary Research and Development Group (EDRDG) — 132,500 words, with readings and English meanings. Search-only kanji forms are skipped.
- [Wiktionary](https://www.wiktionary.org/): the Japanese entries of 18 language editions, extracted by [Kaikki.org](https://kaikki.org/) — Japanese (74,448), English (44,966), Chinese (20,826), Korean (6,255), Russian (5,245), French (5,209), Thai (3,454), Czech (2,866), Polish (2,557), Kurdish (2,135), Portuguese (1,815), Vietnamese (1,772), Italian (1,579), Malay (939), Dutch (732), Turkish (473), Greek (412) and German (161). Every edition contributes readings; the Japanese edition also contributes definitions and the English edition English glosses.
- [Japanese WordNet](https://bond-lab.github.io/wnja/) — 41,452 words, with readings and Japanese definitions
- [Wikidata lexemes](https://www.wikidata.org/wiki/Wikidata:Lexicographical_data) — 15,733 words, with readings and English/Japanese glosses

Morphological analysis and input method dictionaries, which contribute readings:

- [SudachiDict](https://github.com/WorksApplications/SudachiDict) by Works Applications (small, core and notcore) — 139,638 words
- [Mozc](https://github.com/google/mozc), Google's open-source Japanese input method — 120,668 words
- [UniDic](https://clrd.ninjal.ac.jp/unidic/) 2.1.2 by the UniDic Consortium — 78,770 words
- NAIST-jdic, as bundled with [Open JTalk](https://open-jtalk.sourceforge.net/) 1.11 — 47,984 words
- [IPAdic](https://github.com/taku910/mecab/tree/master/mecab-ipadic) by NAIST — 45,496 words
- UniDic-CSJ, as bundled with Open JTalk 1.11 — 43,855 words

Proper nouns are skipped wherever a source marks them: Wiktionary name entries, Wikidata proper-noun lexemes and the proper nouns of the morphological dictionaries, which alone hold about a million person and place names. From the morphological dictionaries only nouns, pronouns, adjectival nouns, adverbs, adnominals, conjunctions and interjections are taken, without affixes. Wiktionary entries for single characters and symbols are skipped too.

Readings are merged across all sources; JMdict and Wiktionary spellings come first, and katakana readings from the other sources are converted to hiragana. Meanings come from the first source that has any: English from JMdict, then English Wiktionary, then Wikidata; Japanese from Japanese Wiktionary, then Japanese WordNet, then Wikidata.

Because JMdict and Wiktionary are licensed under CC BY-SA 4.0, `data/kanji/` is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The [EDRDG licence](https://www.edrdg.org/edrdg/licence.html) requires online services to keep the data current, so rerun `npm run update:kanji` and redeploy regularly (at least monthly).

## Contributing

Issues and pull requests are welcome. If you change the word list, run `npm run build` before opening a pull request.

## License

Code is [MIT](./LICENSE). `data/kanji/` is [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (see [Kanji word data](#kanji-word-data)). Third-party notices are in [NOTICE](./NOTICE).

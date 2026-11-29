import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createInflateRaw, gunzipSync } from "node:zlib";

const SHARD_COUNT = 128;
const OUT_DIR = new URL("../data/kanji/", import.meta.url);
const USER_AGENT = "word-api-kanji-builder/1.0 (https://github.com/fellio/RandomWordAPI)";
const URLS = {
  jmdict: "https://www.edrdg.org/pub/Nihongo/JMdict_e.gz",
  wordnetReleases: "https://api.github.com/repos/bond-lab/wnja/releases/latest",
  wikidata: "https://query.wikidata.org/sparql",
  sudachi: "http://sudachi.s3-website-ap-northeast-1.amazonaws.com/sudachidict-raw/v1",
  unidic: "https://clrd.ninjal.ac.jp/unidic_archive/cwj/2.1.2/unidic-mecab-2.1.2_src.zip",
  openJTalk: "https://downloads.sourceforge.net/project/open-jtalk/Open%20JTalk/open_jtalk-1.11/open_jtalk-1.11.tar.gz",
  ipadic: "https://raw.githubusercontent.com/taku910/mecab/master/mecab-ipadic/",
  mozc: "https://raw.githubusercontent.com/google/mozc/master/src/data/dictionary_oss/",
};
const WIKTIONARY = {
  ja: "日本語", en: "Japanese", zh: "日語", fr: "Japonais", ko: "일본어", ru: "Японский", ku: "Japonî", tr: "Japonca",
  pt: "Japonês", cs: "japonština", it: "Giapponese", nl: "Japans", el: "Japanese", de: "Japanisch",
  pl: "język japoński", vi: "Tiếng Nhật", ms: "Bahasa Jepun", th: "ญี่ปุ่น",
};
const WIKIDATA_QUERY = `SELECT ?l ?lemma ?gloss WHERE {
  ?l dct:language wd:Q5287 ; wikibase:lemma ?lemma ; wikibase:lexicalCategory ?category .
  FILTER(?category != wd:Q147276)
  OPTIONAL { ?l ontolex:sense/skos:definition ?gloss . FILTER(LANG(?gloss) = "en" || LANG(?gloss) = "ja") }
}`;
const SUDACHI_FILES = ["small_lex", "core_lex", "notcore_lex"];
const IPADIC_FILES = [
  "Adj", "Adnominal", "Adverb", "Auxil", "Conjunction", "Filler", "Interjection", "Noun", "Noun.adjv",
  "Noun.adverbal", "Noun.demonst", "Noun.nai", "Noun.name", "Noun.number", "Noun.org", "Noun.others",
  "Noun.place", "Noun.proper", "Noun.verbal", "Others", "Postp", "Postp-col", "Prefix", "Suffix", "Symbol", "Verb",
];
const MOZC_FILES = Array.from({ length: 10 }, (_, i) => `dictionary0${i}.txt`);
const OPEN_JTALK_FILES = ["mecab-naist-jdic/naist-jdic.csv", "mecab-naist-jdic/unidic-csj.csv"];
const UNIDIC_POS = new Set(["名詞", "代名詞", "形状詞", "副詞", "連体詞", "接続詞", "感動詞"]);
const IPADIC_POS = new Set(["名詞", "副詞", "連体詞", "接続詞", "感動詞"]);
const EXCLUDED_POS2 = new Set(["固有名詞", "接尾"]);
const SKIPPED_WIKTIONARY_POS = new Set(["character", "name", "symbol"]);
const WIKTIONARY_READING_TAGS = new Set(["hiragana", "katakana", "transliteration", "canonical", "alternative"]);
const KANJI_WORD = /^\p{Script=Han}+$/u;
const KANA = /^[\u3041-\u3096\u309D\u309E\u30A1-\u30FA\u30FC-\u30FE]+$/;
const READING_ONLY_GLOSS = /^（[^）]*）$/;
const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const words = new Map();

function add(word, source, readings, en = [], ja = []) {
  if (!KANJI_WORD.test(word)) return;
  let entry = words.get(word);
  if (!entry) words.set(word, (entry = { readings: new Map(), en: [], ja: [], sources: new Set() }));
  entry.sources.add(source);
  const keepSpelling = source === "jmdict" || source.startsWith("wiktionary-");
  for (const r of readings) {
    if (!KANA.test(r)) continue;
    const key = toHiragana(r);
    if (!entry.readings.has(key)) entry.readings.set(key, keepSpelling ? r : key);
  }
  addMeanings(entry, "en", source, en);
  addMeanings(entry, "ja", source, ja);
}

function addMeanings(entry, lang, source, list) {
  if (!list.length || (entry[`${lang}From`] ?? source) !== source) return;
  entry[`${lang}From`] = source;
  for (const m of list) if (!entry[lang].includes(m)) entry[lang].push(m);
}

const toHiragana = (s) => s.replace(/[\u30A1-\u30F6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const unescapeXml = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => XML_ENTITIES[e]);
const allTags = (body, re) => [...body.matchAll(re)].map((m) => unescapeXml(m[1]));
const lines = (stream) => createInterface({ input: stream, crlfDelay: Infinity });

async function fetchOk(url, init) {
  const res = await fetch(url, { ...init, headers: { "user-agent": USER_AGENT, ...init?.headers } });
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

async function download(dir, name, url, init) {
  const path = join(dir, name);
  if (existsSync(path)) return path;
  const resolved = typeof url === "function" ? await url() : url;
  console.error(`fetching ${resolved.slice(0, 120)}`);
  const res = await fetchOk(resolved, init);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(`${path}.part`));
  await rename(`${path}.part`, path);
  return path;
}

function zipEntry(buf, name) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("invalid zip archive");
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const entryName = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const offset = buf.readUInt32LE(p + 42);
    if (entryName.endsWith(name)) {
      if (buf.readUInt16LE(p + 10) !== 8) throw new Error(`${name}: unsupported compression`);
      const start = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28);
      return Readable.from([buf.subarray(start, start + size)]).pipe(createInflateRaw());
    }
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  throw new Error(`${name} not found in archive`);
}

async function untar(stream, wanted) {
  const files = new Map();
  let header = Buffer.alloc(0);
  let skip = 0;
  let target = null;
  for await (let chunk of stream) {
    while (chunk.length) {
      if (skip > 0) {
        const n = Math.min(skip, chunk.length);
        if (target) {
          target.chunks.push(chunk.subarray(0, Math.min(n, target.remaining)));
          target.remaining -= Math.min(n, target.remaining);
          if (target.remaining === 0) {
            files.set(target.name, Buffer.concat(target.chunks).toString("utf8"));
            target = null;
          }
        }
        skip -= n;
        chunk = chunk.subarray(n);
        continue;
      }
      const need = 512 - header.length;
      header = Buffer.concat([header, chunk.subarray(0, need)]);
      chunk = chunk.subarray(need);
      if (header.length < 512) break;
      const field = (start, end) => header.toString("utf8", start, end).replace(/\0.*$/s, "").trim();
      const name = field(0, 100);
      const size = parseInt(field(124, 136) || "0", 8);
      header = Buffer.alloc(0);
      skip = Math.ceil(size / 512) * 512;
      const match = name && size > 0 ? wanted.find((w) => name.endsWith(w)) : undefined;
      target = match ? { name: match, chunks: [], remaining: size } : null;
    }
    if (files.size === wanted.length) break;
  }
  for (const name of wanted) if (!files.has(name)) throw new Error(`${name} not found in archive`);
  return files;
}

function readJmdict(xml) {
  for (const [, body] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const rebs = allTags(body, /<r_ele>([\s\S]*?)<\/r_ele>/g).map((r) => ({
      reb: allTags(r, /<reb>([^<]+)</g)[0],
      noKanji: r.includes("<re_nokanji"),
      restr: allTags(r, /<re_restr>([^<]+)</g),
    }));
    const senses = allTags(body, /<sense>([\s\S]*?)<\/sense>/g).map((s) => ({
      stagk: allTags(s, /<stagk>([^<]+)</g),
      gloss: allTags(s, /<gloss[^>]*>([^<]+)</g).join("; "),
    }));
    for (const k of allTags(body, /<k_ele>([\s\S]*?)<\/k_ele>/g)) {
      if (k.includes("&sK;")) continue;
      const keb = allTags(k, /<keb>([^<]+)</g)[0];
      const readings = rebs.filter((r) => !r.noKanji && (!r.restr.length || r.restr.includes(keb))).map((r) => r.reb);
      const en = senses.filter((s) => s.gloss && (!s.stagk.length || s.stagk.includes(keb))).map((s) => s.gloss);
      add(keb, "jmdict", readings, en);
    }
  }
}

async function readWiktionary(path, edition) {
  const source = `wiktionary-${edition}`;
  for await (const line of lines(createReadStream(path))) {
    if (!line) continue;
    const e = JSON.parse(line);
    if (e.lang_code !== "ja" || SKIPPED_WIKTIONARY_POS.has(e.pos) || !KANJI_WORD.test(e.word ?? "")) continue;
    const readings = [];
    for (const f of e.forms ?? []) {
      if (f.ruby?.length && f.ruby.map(([base]) => base).join("") === e.word) readings.push(f.ruby.map(([, r]) => r).join(""));
      else if (f.tags?.length && f.tags.every((t) => WIKTIONARY_READING_TAGS.has(t))) readings.push(f.form);
    }
    const glosses = (e.senses ?? []).map((s) => s.glosses?.at(-1)).filter((g) => g && !READING_ONLY_GLOSS.test(g));
    add(e.word, source, readings, edition === "en" ? glosses : [], edition === "ja" ? glosses : []);
  }
}

function readWordnet(xml) {
  const definitions = new Map();
  for (const [, id, body] of xml.matchAll(/<Synset id="([^"]+)"[^>]*>([\s\S]*?)<\/Synset>/g)) {
    const defs = allTags(body, /<Definition>([^<]+)<\/Definition>/g);
    if (defs.length) definitions.set(id, defs);
  }
  for (const [, body] of xml.matchAll(/<LexicalEntry [^>]*>([\s\S]*?)<\/LexicalEntry>/g)) {
    const lemma = unescapeXml(body.match(/<Lemma writtenForm="([^"]+)"/)[1]);
    const forms = [...body.matchAll(/<Form writtenForm="([^"]+)"(?: script="([a-z]+)")?/g)];
    const readings = forms.filter(([, , script]) => script).map(([, form]) => unescapeXml(form));
    const variants = forms.filter(([, , script]) => !script).map(([, form]) => unescapeXml(form));
    const ja = [...new Set([...body.matchAll(/synset="([^"]+)"/g)].flatMap(([, id]) => definitions.get(id) ?? []))];
    for (const word of [lemma, ...variants]) add(word, "wordnet", readings, [], ja);
  }
}

function readWikidata(json) {
  const lexemes = new Map();
  for (const { l, lemma, gloss } of JSON.parse(json).results.bindings) {
    if (!lexemes.has(l.value)) lexemes.set(l.value, { kanji: new Set(), readings: new Set(), en: new Set(), ja: new Set() });
    const lex = lexemes.get(l.value);
    const lang = lemma["xml:lang"];
    if (lang === "ja") lex.kanji.add(lemma.value);
    else if (lang?.startsWith("ja-")) lex.readings.add(lemma.value);
    if (gloss?.["xml:lang"] === "en" || gloss?.["xml:lang"] === "ja") lex[gloss["xml:lang"]].add(gloss.value);
  }
  for (const lex of lexemes.values()) {
    for (const word of lex.kanji) add(word, "wikidata", [...lex.readings], [...lex.en], [...lex.ja]);
  }
}

async function readMorph(rows, source, posSet, parse) {
  for await (const line of rows) {
    if (!line) continue;
    const [word, pos1, pos2, reading] = parse(line);
    if (posSet.has(pos1) && !EXCLUDED_POS2.has(pos2)) add(word, source, [reading]);
  }
}

async function latestSudachiRelease() {
  const res = await fetchOk(`${URLS.sudachi}/`);
  const release = (await res.text()).match(/(\d{8})\/small_lex\.zip/)?.[1];
  if (!release) throw new Error("could not find the latest SudachiDict release");
  return release;
}

async function latestWordnetXml() {
  const release = await (await fetchOk(URLS.wordnetReleases)).json();
  const asset = release.assets.find((a) => /^wnja-.+\.xml$/.test(a.name));
  if (!asset) throw new Error("could not find the Japanese WordNet XML release");
  return asset.browser_download_url;
}

async function wiktionaryUrl(edition) {
  const base = `https://kaikki.org/${edition === "en" ? "dictionary" : `${edition}wiktionary`}/${encodeURIComponent(WIKTIONARY[edition])}/`;
  const file = (await (await fetchOk(`${base}index.html`)).text()).match(/href="(kaikki\.org-dictionary-[^"]+\.jsonl)"/)?.[1];
  if (!file) throw new Error(`could not find the Kaikki.org JSONL file for ${edition}wiktionary`);
  return base + file;
}

function shardOf(word) {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 0x01000193);
  return (h >>> 0) % SHARD_COUNT;
}

function toJson(word, e) {
  const out = { word };
  if (e.readings.size) out.readings = [...e.readings.values()];
  if (e.en.length || e.ja.length) {
    out.meanings = {};
    if (e.en.length) out.meanings.en = e.en;
    if (e.ja.length) out.meanings.ja = e.ja;
  }
  out.sources = [...e.sources];
  return JSON.stringify(out);
}

const dir = process.env.KANJI_SOURCES ?? (await mkdtemp(join(tmpdir(), "word-api-kanji-")));
await mkdir(dir, { recursive: true });
const sudachiRelease = await latestSudachiRelease();
const wiktionaryEditions = Object.keys(WIKTIONARY);
const [jmdictPath, wordnetPath, wikidataPath, unidicPath, openJTalkPath, ...rest] = await Promise.all([
  download(dir, "JMdict_e.gz", URLS.jmdict),
  download(dir, "wordnet-ja.xml", latestWordnetXml),
  download(dir, "wikidata-lexemes.json", `${URLS.wikidata}?query=${encodeURIComponent(WIKIDATA_QUERY)}`, {
    headers: { accept: "application/sparql-results+json" },
  }),
  download(dir, "unidic-mecab-2.1.2_src.zip", URLS.unidic),
  download(dir, "open_jtalk-1.11.tar.gz", URLS.openJTalk),
  ...wiktionaryEditions.map((ed) => download(dir, `wiktionary-${ed}.jsonl`, () => wiktionaryUrl(ed))),
  ...SUDACHI_FILES.map((f) => download(dir, `sudachi-${sudachiRelease}-${f}.zip`, `${URLS.sudachi}/${sudachiRelease}/${f}.zip`)),
  ...IPADIC_FILES.map((f) => download(dir, `ipadic-${f}.csv`, `${URLS.ipadic}${f}.csv`)),
  ...["id.def", ...MOZC_FILES].map((f) => download(dir, `mozc-${f}`, `${URLS.mozc}${f}`)),
]);
const wiktionaryPaths = rest.splice(0, wiktionaryEditions.length);
const sudachiPaths = rest.splice(0, SUDACHI_FILES.length);
const ipadicPaths = rest.splice(0, IPADIC_FILES.length);
const [mozcIdPath, ...mozcPaths] = rest;

console.error("reading JMdict");
readJmdict(gunzipSync(await readFile(jmdictPath)).toString("utf8"));
for (const [i, edition] of wiktionaryEditions.entries()) {
  console.error(`reading ${edition}.wiktionary`);
  await readWiktionary(wiktionaryPaths[i], edition);
  if (edition === "en") {
    console.error("reading Japanese WordNet");
    readWordnet(await readFile(wordnetPath, "utf8"));
    console.error("reading Wikidata lexemes");
    readWikidata(await readFile(wikidataPath, "utf8"));
  }
}
for (const path of sudachiPaths) {
  console.error(`reading ${path}`);
  await readMorph(lines(zipEntry(await readFile(path), ".csv")), "sudachi", UNIDIC_POS, (l) => {
    const c = l.split(",");
    return [c[4] || c[0], c[5], c[6], c[11]];
  });
}
console.error("reading UniDic");
await readMorph(lines(zipEntry(await readFile(unidicPath), "/lex.csv")), "unidic", UNIDIC_POS, (l) => {
  const c = l.split(",");
  return [c[0], c[4], c[5], c[10]];
});
console.error("reading Open JTalk (UniDic-CSJ, NAIST-jdic)");
const openJTalk = await untar(createReadStream(openJTalkPath).pipe(createGunzip()), OPEN_JTALK_FILES);
const ipadicColumns = (l) => {
  const c = l.split(",");
  return [c[0], c[4], c[5], c[11]];
};
await readMorph(openJTalk.get(OPEN_JTALK_FILES[1]).split("\n"), "unidic-csj", IPADIC_POS, ipadicColumns);
await readMorph(openJTalk.get(OPEN_JTALK_FILES[0]).split("\n"), "naist-jdic", IPADIC_POS, ipadicColumns);
console.error("reading IPAdic");
const eucJp = new TextDecoder("euc-jp");
for (const path of ipadicPaths) await readMorph(eucJp.decode(await readFile(path)).split("\n"), "ipadic", IPADIC_POS, ipadicColumns);
console.error("reading Mozc");
const mozcPos = new Map(
  (await readFile(mozcIdPath, "utf8")).split("\n").filter(Boolean).map((l) => {
    const [id, pos] = l.split(" ");
    return [id, pos.split(",")];
  }),
);
for (const path of mozcPaths) {
  await readMorph((await readFile(path, "utf8")).split("\n"), "mozc", IPADIC_POS, (l) => {
    const [reading, lid, , , word] = l.split("\t");
    const [pos1, pos2] = mozcPos.get(lid) ?? [];
    return [word, pos1, pos2, reading];
  });
}

const shards = Array.from({ length: SHARD_COUNT }, () => []);
for (const word of [...words.keys()].sort()) shards[shardOf(word)].push(toJson(word, words.get(word)));
await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });
await Promise.all(
  shards.map((s, i) => writeFile(new URL(`${i.toString(16).padStart(2, "0")}.jsonl`, OUT_DIR), s.join("\n") + "\n")),
);
await writeFile(new URL("index.json", OUT_DIR), JSON.stringify({ total: words.size, shards: shards.map((s) => s.length) }) + "\n");
if (!process.env.KANJI_SOURCES) await rm(dir, { recursive: true, force: true });

const count = (pred) => [...words.values()].filter(pred).length;
const bySource = {};
for (const e of words.values()) for (const s of e.sources) bySource[s] = (bySource[s] ?? 0) + 1;
console.error(
  JSON.stringify(
    {
      sudachiRelease,
      total: words.size,
      bySource,
      withReadings: count((e) => e.readings.size),
      withEnglish: count((e) => e.en.length),
      withJapanese: count((e) => e.ja.length),
    },
    null,
    2,
  ),
);

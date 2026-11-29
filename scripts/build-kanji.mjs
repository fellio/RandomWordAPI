import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createInflateRaw, gunzipSync } from "node:zlib";

const OUT_FILE = new URL("../data/kanji.txt", import.meta.url);
const SOURCE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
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
const WIKIDATA_QUERY = `SELECT ?lemma WHERE {
  ?l dct:language wd:Q5287 ; wikibase:lemma ?lemma ; wikibase:lexicalCategory ?category .
  FILTER(?category != wd:Q147276 && LANG(?lemma) = "ja")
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
const KANJI_WORD = /^[\p{Unified_Ideograph}々〇〻]+$/u;
const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const words = new Map();

function add(word, source) {
  const normalized = word?.normalize("NFC");
  if (!normalized || !KANJI_WORD.test(normalized)) return;
  if (!words.has(normalized)) words.set(normalized, new Set());
  words.get(normalized).add(source);
}

const unescapeXml = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => XML_ENTITIES[e]);
const lines = (stream) => createInterface({ input: stream, crlfDelay: Infinity });

async function fetchOk(url, init) {
  const res = await fetch(url, { ...init, headers: { "user-agent": USER_AGENT, ...init?.headers } });
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

async function download(dir, name, url, { init, versioned = false } = {}) {
  const path = join(dir, name);
  const cached = await stat(path).catch(() => null);
  if (cached && (versioned || Date.now() - cached.mtimeMs < SOURCE_MAX_AGE_MS)) return path;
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
  for (const [, k] of xml.matchAll(/<k_ele>([\s\S]*?)<\/k_ele>/g)) {
    if (!k.includes("&sK;")) add(unescapeXml(k.match(/<keb>([^<]+)</)[1]), "jmdict");
  }
}

async function readWiktionary(path, edition) {
  for await (const line of lines(createReadStream(path))) {
    if (!line) continue;
    const e = JSON.parse(line);
    if (e.lang_code === "ja" && !SKIPPED_WIKTIONARY_POS.has(e.pos)) add(e.word, `wiktionary-${edition}`);
  }
}

function readWordnet(xml) {
  for (const [, body] of xml.matchAll(/<LexicalEntry [^>]*>([\s\S]*?)<\/LexicalEntry>/g)) {
    add(unescapeXml(body.match(/<Lemma writtenForm="([^"]+)"/)[1]), "wordnet");
    for (const [, form, script] of body.matchAll(/<Form writtenForm="([^"]+)"(?: script="([a-z]+)")?/g)) {
      if (!script) add(unescapeXml(form), "wordnet");
    }
  }
}

function readWikidata(json) {
  for (const { lemma } of JSON.parse(json).results.bindings) {
    if (lemma["xml:lang"] === "ja") add(lemma.value, "wikidata");
  }
}

async function readMorph(rows, source, posSet, parse) {
  for await (const line of rows) {
    if (!line) continue;
    const [word, pos1, pos2] = parse(line);
    if (posSet.has(pos1) && !EXCLUDED_POS2.has(pos2)) add(word, source);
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

const dir = process.env.KANJI_SOURCES ?? (await mkdtemp(join(tmpdir(), "word-api-kanji-")));
await mkdir(dir, { recursive: true });
const sudachiRelease = await latestSudachiRelease();
const wiktionaryEditions = Object.keys(WIKTIONARY);
const [jmdictPath, wordnetPath, wikidataPath, unidicPath, openJTalkPath, ...rest] = await Promise.all([
  download(dir, "JMdict_e.gz", URLS.jmdict),
  download(dir, "wordnet-ja.xml", latestWordnetXml),
  download(dir, "wikidata-lemmas.json", `${URLS.wikidata}?query=${encodeURIComponent(WIKIDATA_QUERY)}`, {
    init: { headers: { accept: "application/sparql-results+json" } },
  }),
  download(dir, "unidic-mecab-2.1.2_src.zip", URLS.unidic, { versioned: true }),
  download(dir, "open_jtalk-1.11.tar.gz", URLS.openJTalk, { versioned: true }),
  ...wiktionaryEditions.map((ed) => download(dir, `wiktionary-${ed}.jsonl`, () => wiktionaryUrl(ed))),
  ...SUDACHI_FILES.map((f) =>
    download(dir, `sudachi-${sudachiRelease}-${f}.zip`, `${URLS.sudachi}/${sudachiRelease}/${f}.zip`, { versioned: true }),
  ),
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
}
console.error("reading Japanese WordNet");
readWordnet(await readFile(wordnetPath, "utf8"));
console.error("reading Wikidata lexemes");
readWikidata(await readFile(wikidataPath, "utf8"));
for (const path of sudachiPaths) {
  console.error(`reading ${path}`);
  await readMorph(lines(zipEntry(await readFile(path), ".csv")), "sudachi", UNIDIC_POS, (l) => {
    const c = l.split(",");
    return [c[4] || c[0], c[5], c[6]];
  });
}
console.error("reading UniDic");
await readMorph(lines(zipEntry(await readFile(unidicPath), "/lex.csv")), "unidic", UNIDIC_POS, (l) => {
  const c = l.split(",");
  return [c[0], c[4], c[5]];
});
console.error("reading Open JTalk (UniDic-CSJ, NAIST-jdic)");
const openJTalk = await untar(createReadStream(openJTalkPath).pipe(createGunzip()), OPEN_JTALK_FILES);
const ipadicColumns = (l) => {
  const c = l.split(",");
  return [c[0], c[4], c[5]];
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
    const [, lid, , , word] = l.split("\t");
    const [pos1, pos2] = mozcPos.get(lid) ?? [];
    return [word, pos1, pos2];
  });
}

await writeFile(OUT_FILE, [...words.keys()].sort().join("\n") + "\n");
if (!process.env.KANJI_SOURCES) await rm(dir, { recursive: true, force: true });

const bySource = {};
for (const sources of words.values()) for (const s of sources) bySource[s] = (bySource[s] ?? 0) + 1;
console.error(JSON.stringify({ sudachiRelease, total: words.size, bySource }, null, 2));

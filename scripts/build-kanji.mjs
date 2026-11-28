import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInflateRaw, gunzipSync } from "node:zlib";

const SHARD_COUNT = 64;
const OUT_DIR = new URL("../data/kanji/", import.meta.url);
const SUDACHI_BASE = "http://sudachi.s3-website-ap-northeast-1.amazonaws.com/sudachidict-raw/v1";
const SOURCES = {
  jmdict: "https://www.edrdg.org/pub/Nihongo/JMdict_e.gz",
  wiktionary: "https://kaikki.org/jawiktionary/%E6%97%A5%E6%9C%AC%E8%AA%9E/kaikki.org-dictionary-%E6%97%A5%E6%9C%AC%E8%AA%9E.jsonl",
  unidic: "https://clrd.ninjal.ac.jp/unidic_archive/cwj/2.1.2/unidic-mecab-2.1.2_src.zip",
  ipadic: "https://raw.githubusercontent.com/taku910/mecab/master/mecab-ipadic/",
};
const SUDACHI_FILES = ["small_lex", "core_lex", "notcore_lex"];
const IPADIC_FILES = [
  "Adj", "Adnominal", "Adverb", "Auxil", "Conjunction", "Filler", "Interjection", "Noun", "Noun.adjv",
  "Noun.adverbal", "Noun.demonst", "Noun.nai", "Noun.name", "Noun.number", "Noun.org", "Noun.others",
  "Noun.place", "Noun.proper", "Noun.verbal", "Others", "Postp", "Postp-col", "Prefix", "Suffix", "Symbol", "Verb",
];
const UNIDIC_POS = new Set(["名詞", "代名詞", "形状詞", "副詞", "連体詞", "接続詞", "感動詞"]);
const IPADIC_POS = new Set(["名詞", "副詞", "連体詞", "接続詞", "感動詞"]);
const EXCLUDED_POS2 = new Set(["固有名詞", "接尾"]);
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
  for (const r of readings) {
    if (!KANA.test(r)) continue;
    const key = toHiragana(r);
    if (!entry.readings.has(key)) entry.readings.set(key, source === "jmdict" || source === "wiktionary" ? r : key);
  }
  for (const m of en) if (!entry.en.includes(m)) entry.en.push(m);
  for (const m of ja) if (!entry.ja.includes(m)) entry.ja.push(m);
}

const toHiragana = (s) => s.replace(/[\u30A1-\u30F6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const unescapeXml = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => XML_ENTITIES[e]);
const allTags = (body, re) => [...body.matchAll(re)].map((m) => unescapeXml(m[1]));

async function download(url, dir, name) {
  const path = join(dir, name);
  if (existsSync(path)) return path;
  console.error(`fetching ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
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

const lines = (stream) => createInterface({ input: stream, crlfDelay: Infinity });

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

async function readWiktionary(path) {
  for await (const line of lines(createReadStream(path))) {
    if (!line) continue;
    const e = JSON.parse(line);
    if (e.lang_code !== "ja" || !KANJI_WORD.test(e.word)) continue;
    const readings = (e.forms ?? []).filter((f) => f.tags?.length === 1 && f.tags[0] === "transliteration").map((f) => f.form);
    const ja = (e.senses ?? []).map((s) => s.glosses?.at(-1)).filter((g) => g && !READING_ONLY_GLOSS.test(g));
    add(e.word, "wiktionary", readings, [], ja);
  }
}

async function readMorphCsv(rows, source, posSet, parse) {
  for await (const line of rows) {
    const [word, pos1, pos2, reading] = parse(line.split(","));
    if (posSet.has(pos1) && !EXCLUDED_POS2.has(pos2)) add(word, source, [reading]);
  }
}

async function latestSudachiRelease() {
  const res = await fetch(`${SUDACHI_BASE}/`);
  if (!res.ok) throw new Error(`${SUDACHI_BASE}/: HTTP ${res.status}`);
  const release = (await res.text()).match(/(\d{8})\/small_lex\.zip/)?.[1];
  if (!release) throw new Error("could not find the latest SudachiDict release");
  return release;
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

const sourceDir = process.env.KANJI_SOURCES ?? (await mkdtemp(join(tmpdir(), "word-api-kanji-")));
await mkdir(sourceDir, { recursive: true });
const sudachiRelease = await latestSudachiRelease();
const sudachiZips = SUDACHI_FILES.map((f) => [`${SUDACHI_BASE}/${sudachiRelease}/${f}.zip`, `sudachi-${sudachiRelease}-${f}.zip`]);
const [jmdictPath, wiktionaryPath, unidicPath, ...rest] = await Promise.all([
  download(SOURCES.jmdict, sourceDir, "JMdict_e.gz"),
  download(SOURCES.wiktionary, sourceDir, "wiktionary-ja.jsonl"),
  download(SOURCES.unidic, sourceDir, "unidic-mecab-2.1.2_src.zip"),
  ...sudachiZips.map(([url, name]) => download(url, sourceDir, name)),
  ...IPADIC_FILES.map((f) => download(`${SOURCES.ipadic}${f}.csv`, sourceDir, `ipadic-${f}.csv`)),
]);
const sudachiPaths = rest.slice(0, SUDACHI_FILES.length);
const ipadicPaths = rest.slice(SUDACHI_FILES.length);

console.error("reading JMdict");
readJmdict(gunzipSync(await readFile(jmdictPath)).toString("utf8"));
console.error("reading Wiktionary");
await readWiktionary(wiktionaryPath);
for (const path of sudachiPaths) {
  console.error(`reading ${path}`);
  await readMorphCsv(lines(zipEntry(await readFile(path), ".csv")), "sudachi", UNIDIC_POS, (c) => [c[4] || c[0], c[5], c[6], c[11]]);
}
console.error("reading UniDic");
await readMorphCsv(lines(zipEntry(await readFile(unidicPath), "/lex.csv")), "unidic", UNIDIC_POS, (c) => [c[0], c[4], c[5], c[10]]);
console.error("reading IPAdic");
const eucJp = new TextDecoder("euc-jp");
for (const path of ipadicPaths) {
  await readMorphCsv(eucJp.decode(await readFile(path)).split("\n"), "ipadic", IPADIC_POS, (c) => [c[0], c[4], c[5], c[11]]);
}

const shards = Array.from({ length: SHARD_COUNT }, () => []);
for (const word of [...words.keys()].sort()) shards[shardOf(word)].push(toJson(word, words.get(word)));
await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });
await Promise.all(
  shards.map((s, i) => writeFile(new URL(`${i.toString(16).padStart(2, "0")}.jsonl`, OUT_DIR), s.join("\n") + "\n")),
);
if (!process.env.KANJI_SOURCES) await rm(sourceDir, { recursive: true, force: true });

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
      singleKanji: [...words.keys()].filter((w) => [...w].length === 1).length,
    },
    null,
    2,
  ),
);

import { randomIndex, type Env } from "./words";

type Ctx = EventContext<Env, string, unknown>;

export interface KanjiWord {
  word: string;
  type: "kanji";
  length: number;
  readings: string[];
  meanings: { en: string[]; ja: string[] };
  sources: string[];
}

interface KanjiLine {
  word: string;
  readings?: string[];
  meanings?: { en?: string[]; ja?: string[] };
  sources: string[];
}

interface Shard {
  lines: string[];
  index: Map<string, string>;
}

interface Manifest {
  total: number;
  shards: number[];
}

const SHARD_COUNT = 128;
const LINE_PREFIX = '{"word":"';
const KANJI_WORD = /^\p{Script=Han}+$/u;
const shards = new Map<number, Promise<Shard>>();
let manifest: Promise<Manifest> | null = null;

export function isKanjiWord(s: string): boolean {
  return KANJI_WORD.test(s);
}

function shardOf(word: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 0x01000193);
  return (h >>> 0) % SHARD_COUNT;
}

async function fetchAsset(ctx: Ctx, path: string): Promise<Response> {
  const res = await ctx.env.ASSETS.fetch(new URL(path, ctx.request.url));
  if (!res.ok) throw new Error(`failed to load ${path}: ${res.status}`);
  return res;
}

function loadShard(ctx: Ctx, id: number): Promise<Shard> {
  const cached = shards.get(id);
  if (cached) return cached;
  const shard = (async () => {
    const res = await fetchAsset(ctx, `/kanji/${id.toString(16).padStart(2, "0")}.jsonl`);
    const lines = (await res.text()).split("\n").filter((line) => line.startsWith(LINE_PREFIX));
    const index = new Map(lines.map((line) => [line.slice(LINE_PREFIX.length, line.indexOf('"', LINE_PREFIX.length)), line]));
    return { lines, index };
  })().catch((e) => {
    shards.delete(id);
    throw e;
  });
  shards.set(id, shard);
  return shard;
}

function loadManifest(ctx: Ctx): Promise<Manifest> {
  manifest ??= fetchAsset(ctx, "/kanji/index.json")
    .then((res) => res.json<Manifest>())
    .catch((e) => {
      manifest = null;
      throw e;
    });
  return manifest;
}

function toKanjiWord(line: string): KanjiWord {
  const e = JSON.parse(line) as KanjiLine;
  return {
    word: e.word,
    type: "kanji",
    length: [...e.word].length,
    readings: e.readings ?? [],
    meanings: { en: e.meanings?.en ?? [], ja: e.meanings?.ja ?? [] },
    sources: e.sources,
  };
}

export async function findKanjiWord(ctx: Ctx, word: string): Promise<KanjiWord | null> {
  const line = (await loadShard(ctx, shardOf(word))).index.get(word);
  return line ? toKanjiWord(line) : null;
}

export async function randomKanjiWords(ctx: Ctx, count: number): Promise<KanjiWord[]> {
  const { total, shards: sizes } = await loadManifest(ctx);
  let pick = randomIndex(total);
  let id = 0;
  while (pick >= sizes[id]) pick -= sizes[id++];
  const { lines } = await loadShard(ctx, id);
  const picked = new Set([pick]);
  while (picked.size < Math.min(count, lines.length)) picked.add(randomIndex(lines.length));
  return [...picked].map((i) => toKanjiWord(lines[i]));
}

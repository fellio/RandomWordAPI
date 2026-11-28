import type { Env } from "./words";

type Ctx = EventContext<Env, string, unknown>;

export interface KanjiWord {
  readings: string[];
  meanings: { en: string[]; ja: string[] };
  sources: string[];
}

interface KanjiLine {
  readings?: string[];
  meanings?: { en?: string[]; ja?: string[] };
  sources: string[];
}

const SHARD_COUNT = 64;
const LINE_PREFIX = '{"word":"';
const KANJI_WORD = /^\p{Script=Han}+$/u;
const shards = new Map<number, Promise<Map<string, string>>>();

export function isKanjiWord(s: string): boolean {
  return KANJI_WORD.test(s);
}

function shardOf(word: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 0x01000193);
  return (h >>> 0) % SHARD_COUNT;
}

function loadShard(ctx: Ctx, id: number): Promise<Map<string, string>> {
  const cached = shards.get(id);
  if (cached) return cached;
  const name = id.toString(16).padStart(2, "0");
  const shard = (async () => {
    const res = await ctx.env.ASSETS.fetch(new URL(`/kanji/${name}.jsonl`, ctx.request.url));
    if (!res.ok) throw new Error(`failed to load kanji/${name}.jsonl: ${res.status}`);
    const index = new Map<string, string>();
    for (const line of (await res.text()).split("\n")) {
      if (!line.startsWith(LINE_PREFIX)) continue;
      index.set(line.slice(LINE_PREFIX.length, line.indexOf('"', LINE_PREFIX.length)), line);
    }
    return index;
  })().catch((e) => {
    shards.delete(id);
    throw e;
  });
  shards.set(id, shard);
  return shard;
}

export async function findKanjiWord(ctx: Ctx, word: string): Promise<KanjiWord | null> {
  const line = (await loadShard(ctx, shardOf(word))).get(word);
  if (!line) return null;
  const e = JSON.parse(line) as KanjiLine;
  return {
    readings: e.readings ?? [],
    meanings: { en: e.meanings?.en ?? [], ja: e.meanings?.ja ?? [] },
    sources: e.sources,
  };
}

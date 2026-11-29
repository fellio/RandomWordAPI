export interface Env {
  ASSETS: Fetcher;
}

export type Ctx = EventContext<Env, string, unknown>;
export type Body = Record<string, unknown>;

export interface Input {
  body: Body;
  query: URLSearchParams;
}

export interface WordSource {
  path: string;
  normalize(input: string): string;
}

type Handler = (ctx: Ctx, input: Input) => Promise<Response>;

const ALLOWED_METHODS = "GET, HEAD, POST, OPTIONS";
const MAX_BODY_BYTES = 16 * 1024;
const SEARCH_MODES = ["prefix", "contains", "suffix"] as const;
type SearchMode = (typeof SEARCH_MODES)[number];

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": ALLOWED_METHODS,
  "access-control-allow-headers": "content-type",
};

export const ENGLISH: WordSource = { path: "/words.txt", normalize: (s) => s.toLowerCase() };

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

export function errorJson(message: string, status = 400): Response {
  return json({ error: message }, status);
}

export function handleOptions(): Response {
  return new Response(null, { status: 204, headers: { ...JSON_HEADERS, "access-control-max-age": "86400" } });
}

export function methodNotAllowed(): Response {
  return json({ error: "method not allowed" }, 405, { allow: ALLOWED_METHODS });
}

export function endpoint(handle: Handler) {
  const run = async (ctx: Ctx, withBody: boolean): Promise<Response> => {
    try {
      const body = withBody ? await readJsonBody(ctx.request) : {};
      return await handle(ctx, { body, query: new URL(ctx.request.url).searchParams });
    } catch (e) {
      if (e instanceof HttpError) return errorJson(e.message, e.status);
      console.error(e);
      return errorJson("internal error", 500);
    }
  };
  const onRequestGet: PagesFunction<Env> = (ctx) => run(ctx, false);
  const onRequestHead: PagesFunction<Env> = async (ctx) => {
    const res = await run(ctx, false);
    return new Response(null, { status: res.status, headers: res.headers });
  };
  const onRequestPost: PagesFunction<Env> = (ctx) => run(ctx, true);
  return { onRequest: methodNotAllowed, onRequestGet, onRequestHead, onRequestOptions: handleOptions, onRequestPost };
}

export function randomWords(source: WordSource) {
  return endpoint(async (ctx, input) => {
    const count = intParam(input, "count", 1, 1, 100, "count must be an integer between 1 and 100");
    const words = (await loadWordList(ctx, source.path)).sample(count);
    return count === 1 ? json({ word: words[0] }) : json({ words, count: words.length });
  });
}

export function allWords(source: WordSource) {
  return endpoint(async (ctx, input) => {
    const limit = intParam(input, "limit", 100, 1, 1000, "limit must be an integer between 1 and 1000");
    const offset = intParam(input, "offset", 0, 0, Number.MAX_SAFE_INTEGER, "offset must be a non-negative integer");
    const list = await loadWordList(ctx, source.path);
    const words = list.slice(offset, limit);
    return json({ words, count: words.length, total: list.size, limit, offset });
  });
}

export function searchWords(source: WordSource) {
  return endpoint(async (ctx, input) => {
    const q = stringParam(input, "q");
    if (!q) throw new HttpError(400, "query parameter 'q' is required");
    const mode = stringParam(input, "mode") ?? "prefix";
    if (!isSearchMode(mode)) throw new HttpError(400, `mode must be one of: ${SEARCH_MODES.join(", ")}`);
    const limit = intParam(input, "limit", 100, 1, 1000, "limit must be an integer between 1 and 1000");
    const words = (await loadWordList(ctx, source.path)).search(source.normalize(q), mode, limit);
    return json({ words, count: words.length, query: q, mode, limit });
  });
}

function isSearchMode(mode: string): mode is SearchMode {
  return (SEARCH_MODES as readonly string[]).includes(mode);
}

function param({ body, query }: Input, key: string): unknown {
  return Object.hasOwn(body, key) ? body[key] : (query.get(key) ?? undefined);
}

function intParam(input: Input, key: string, def: number, min: number, max: number, message: string): number {
  const v = param(input, key);
  if (v === undefined) return def;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, message);
  return n;
}

function stringParam(input: Input, key: string): string | undefined {
  const v = param(input, key);
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string") throw new HttpError(400, `${key} must be a string`);
  return v;
}

async function readJsonBody(request: Request): Promise<Body> {
  const tooLarge = () => new HttpError(413, `request body must be at most ${MAX_BODY_BYTES} bytes`);
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) throw tooLarge();
  let text = "";
  if (request.body) {
    const decoder = new TextDecoder();
    let size = 0;
    for await (const chunk of request.body) {
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) throw tooLarge();
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
  }
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid JSON body");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, "JSON body must be an object");
  }
  return parsed as Body;
}

function randomIndex(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  let v: number;
  do {
    crypto.getRandomValues(buf);
    v = buf[0];
  } while (v >= limit);
  return v % max;
}

export class WordList {
  readonly size: number;
  private readonly text: string;
  private readonly starts: Uint32Array;

  constructor(text: string) {
    this.text = text.endsWith("\n") ? text : `${text}\n`;
    const starts: number[] = [];
    for (let start = 0, end = 0; start < this.text.length; start = end + 1) {
      end = this.text.indexOf("\n", start);
      if (end > start) starts.push(start);
    }
    this.starts = Uint32Array.from(starts);
    this.size = starts.length;
  }

  at(i: number): string {
    const start = this.starts[i];
    return this.text.slice(start, this.text.indexOf("\n", start));
  }

  has(word: string): boolean {
    const i = this.lowerBound(word);
    return i < this.size && this.at(i) === word;
  }

  slice(offset: number, limit: number): string[] {
    const words: string[] = [];
    for (let i = offset; i < Math.min(offset + limit, this.size); i++) words.push(this.at(i));
    return words;
  }

  sample(count: number): string[] {
    const picked = new Set<number>();
    while (picked.size < Math.min(count, this.size)) picked.add(randomIndex(this.size));
    return [...picked].map((i) => this.at(i));
  }

  search(needle: string, mode: SearchMode, limit: number): string[] {
    const words: string[] = [];
    if (mode === "prefix") {
      for (let i = this.lowerBound(needle); i < this.size && words.length < limit; i++) {
        const word = this.at(i);
        if (!word.startsWith(needle)) break;
        words.push(word);
      }
    } else if (!needle.includes("\n")) {
      const pattern = mode === "suffix" ? `${needle}\n` : needle;
      for (let p = this.text.indexOf(pattern); p !== -1 && words.length < limit; ) {
        const end = this.text.indexOf("\n", p);
        words.push(this.text.slice(this.text.lastIndexOf("\n", p) + 1, end));
        p = this.text.indexOf(pattern, end + 1);
      }
    }
    return words;
  }

  private lowerBound(word: string): number {
    let lo = 0;
    let hi = this.size;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.at(mid) < word) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

const lists = new Map<string, WordList>();
const loading = new Map<string, Promise<WordList>>();

export function loadWordList(ctx: Ctx, path: string): Promise<WordList> {
  const cached = lists.get(path);
  if (cached) return Promise.resolve(cached);
  let pending = loading.get(path);
  if (!pending) {
    pending = fetchWordList(ctx, path).finally(() => loading.delete(path));
    loading.set(path, pending);
    ctx.waitUntil(pending.catch(() => {}));
  }
  return pending;
}

async function fetchWordList(ctx: Ctx, path: string): Promise<WordList> {
  const res = await ctx.env.ASSETS.fetch(new URL(path, ctx.request.url));
  if (!res.ok) throw new Error(`failed to load ${path}: ${res.status}`);
  const list = new WordList(await res.text());
  lists.set(path, list);
  return list;
}

import {
  loadWords,
  pickString,
  readJsonBody,
  json,
  errorJson,
  handleOptions,
  methodNotAllowed,
  type Env,
} from "../_lib/words";
import { findKanjiWord, isKanjiWord } from "../_lib/kanji";

export const onRequestOptions = () => handleOptions();
export const onRequest = methodNotAllowed;

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function handle(
  ctx: EventContext<Env, string, unknown>,
  body: Record<string, unknown>,
) {
  const url = new URL(ctx.request.url);
  const fromBody = pickString(body, url, "word");
  const raw = fromBody ?? decodeParam(String(ctx.params.word ?? ""));
  if (isKanjiWord(raw)) {
    const entry = await findKanjiWord(ctx, raw);
    if (!entry) return json({ word: raw, exists: false, type: "kanji" }, 404);
    const { word: kanji, ...details } = entry;
    return json({ word: kanji, exists: true, ...details });
  }
  const word = raw.toLowerCase();
  if (!word) return errorJson("word is required");
  const words = await loadWords(ctx);
  const exists = words.includes(word);
  if (!exists) return json({ word, exists: false }, 404);
  return json({ word, exists: true, length: word.length });
}

export const onRequestGet: PagesFunction<Env> = async (ctx) => handle(ctx, {});

export const onRequestPost: PagesFunction<Env> = async (ctx) => {
  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(ctx.request);
  } catch (e) {
    return errorJson(e instanceof Error ? e.message : "invalid JSON body");
  }
  return handle(ctx, body);
};

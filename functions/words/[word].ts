import { isKanjiWord, JAPANESE } from "../_lib/kanji";
import { endpoint, ENGLISH, HttpError, json, loadWordList } from "../_lib/words";

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export const { onRequest, onRequestGet, onRequestHead, onRequestOptions, onRequestPost } = endpoint(async (ctx, { body }) => {
  const fromBody = body.word;
  if (fromBody !== undefined && typeof fromBody !== "string") throw new HttpError(400, "word must be a string");
  const raw = (fromBody || decodeParam(String(ctx.params.word ?? ""))).normalize("NFC");
  const source = isKanjiWord(raw) ? JAPANESE : ENGLISH;
  const word = source.normalize(raw);
  if (!word) throw new HttpError(400, "word is required");
  const list = await loadWordList(ctx, source.path);
  if (!list.has(word)) return json({ word, exists: false }, 404);
  return json({ word, exists: true, length: [...word].length });
});

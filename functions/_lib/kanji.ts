import type { WordSource } from "./words";

const KANJI_WORD = /^[\p{Unified_Ideograph}々〇〻]+$/u;

export const JAPANESE: WordSource = { path: "/kanji.txt", normalize: (s) => s.normalize("NFC") };

export function isKanjiWord(s: string): boolean {
  return KANJI_WORD.test(s);
}

import { JAPANESE } from "../_lib/kanji";
import { allWords } from "../_lib/words";

export const { onRequest, onRequestGet, onRequestHead, onRequestOptions, onRequestPost } = allWords(JAPANESE);

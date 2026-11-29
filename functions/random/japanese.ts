import { JAPANESE } from "../_lib/kanji";
import { randomWords } from "../_lib/words";

export const { onRequest, onRequestGet, onRequestHead, onRequestOptions, onRequestPost } = randomWords(JAPANESE);

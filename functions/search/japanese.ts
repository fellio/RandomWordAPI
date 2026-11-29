import { JAPANESE } from "../_lib/kanji";
import { searchWords } from "../_lib/words";

export const { onRequest, onRequestGet, onRequestHead, onRequestOptions, onRequestPost } = searchWords(JAPANESE);

import { ENGLISH, searchWords } from "./_lib/words";

export const { onRequest, onRequestGet, onRequestHead, onRequestOptions, onRequestPost } = searchWords(ENGLISH);

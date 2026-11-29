import { allWords, ENGLISH } from "./_lib/words";

export const { onRequest, onRequestGet, onRequestHead, onRequestOptions, onRequestPost } = allWords(ENGLISH);

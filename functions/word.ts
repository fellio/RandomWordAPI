import { ENGLISH, randomWords } from "./_lib/words";

export const { onRequest, onRequestGet, onRequestHead, onRequestOptions, onRequestPost } = randomWords(ENGLISH);

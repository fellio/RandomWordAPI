import { errorJson } from "./_lib/words";

export const onRequest = () => errorJson("not found", 404);

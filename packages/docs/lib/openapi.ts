import type { Document } from "fumadocs-openapi";
import { createOpenAPI } from "fumadocs-openapi/server";

import type { Lang } from "./i18n.ts";
import { buildOpenApi } from "./openapi/build.ts";
import { localizeDocument } from "./openapi/localize.ts";

/** The API reference's document in a language: built from the contract, never fetched.
 *  Fumadocs types its input as 3.2, and upgrades a 3.1 document when it loads it. */
export const openapi = (lang: Lang) =>
  createOpenAPI({ input: { fortrip: () => localizeDocument(lang, buildOpenApi()) as unknown as Document } });

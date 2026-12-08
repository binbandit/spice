import { createFromSource } from "fumadocs-core/search/server";

import { source } from "@/lib/source";

// Exported once at build time as a static index; the browser downloads and searches it.
export const revalidate = false;

export const { staticGET: GET } = createFromSource(source, {
  language: "english",
});

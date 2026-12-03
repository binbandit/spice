import type { StandardSchemaV1 } from "@standard-schema/spec";

import type { Catalog } from "@/catalog/catalog";
import { recordById } from "@/catalog/records";
import type { EntryRecord } from "@/catalog/records";
import { hasSlot } from "@/catalog/surfaces";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";

export type ParseFailure =
  | "not-a-string"
  | "empty"
  | "over-length"
  | "grammar"
  | "surface"
  | "entrypoint"
  | "params-undeclared"
  | "params-json"
  | "params-schema"
  | "params-async-schema";

export type ParsedLocation =
  | { readonly ok: true; readonly link: Link; readonly text: string }
  | {
      readonly ok: false;
      readonly reason: ParseFailure;
      readonly issues?: readonly StandardSchemaV1.Issue[];
    };

const MAX_LOCATION_LENGTH = 4096;
const SLOT_NAME = /^[a-z][a-z0-9-]{0,31}$/u;

const failed = (reason: ParseFailure): ParsedLocation => ({
  ok: false,
  reason,
});

const withText = (link: Link): ParsedLocation => {
  const text = locationText(link);
  return text === null
    ? {
        issues: [
          {
            message:
              "the schema output is not plain data, so the link has no text",
          },
        ],
        ok: false,
        reason: "params-schema",
      }
    : { link, ok: true, text };
};

// Params go through the entrypoint's schema, so a parsed link is always one its loader can trust.
const linkWith = (entry: EntryRecord, params: unknown): ParsedLocation => {
  const schema = entry.params;
  if (schema === undefined) {
    return withText(entry.handle.link(params));
  }
  const result = schema["~standard"].validate(params);
  if (result instanceof Promise) {
    return failed("params-async-schema");
  }
  return result.issues === undefined
    ? withText(entry.handle.link(result.value))
    : { issues: result.issues, ok: false, reason: "params-schema" };
};

const parseJson = (text: string): { readonly value: unknown } | null => {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
};

/** Reads a location text (`<surface>:<entrypointId>[?<JSON params>]`) back into a link of the catalog. */
export const parseLocation = (
  catalog: Catalog,
  text: unknown
): ParsedLocation => {
  if (typeof text !== "string") {
    return failed("not-a-string");
  }
  if (text.length === 0) {
    return failed("empty");
  }
  if (text.length > MAX_LOCATION_LENGTH) {
    return failed("over-length");
  }
  const query = text.indexOf("?");
  const head = query === -1 ? text : text.slice(0, query);
  const colon = head.indexOf(":");
  if (colon === -1) {
    return failed("grammar");
  }
  const surface = head.slice(0, colon);
  const id = head.slice(colon + 1);
  if (!SLOT_NAME.test(surface) || id.length === 0) {
    return failed("grammar");
  }
  if (!hasSlot(catalog.surfaces, surface)) {
    return failed("surface");
  }
  const entry = recordById(catalog, id);
  if (entry === null || entry.surface !== surface) {
    return failed("entrypoint");
  }
  if (query === -1) {
    return linkWith(entry, undefined);
  }
  if (entry.params === undefined) {
    return failed("params-undeclared");
  }
  const parsed = parseJson(text.slice(query + 1));
  return parsed === null
    ? failed("params-json")
    : linkWith(entry, parsed.value);
};

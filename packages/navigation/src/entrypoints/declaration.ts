import { EntrypointLinkWithoutIdentityError } from "@/entrypoints/identity-error";
import { EntrypointLinkBeforeDiscoveryError } from "@/entrypoints/link-errors";
import type {
  EntrypointDeclaration,
  EntrypointOptions,
  EntrypointShape,
} from "@/entrypoints/types";
import { createLink, locationText } from "@/links/link";
import type { Link } from "@/links/link";

interface Binding {
  readonly id: string;
  readonly surface: string;
}

// Declarations are frozen tokens; what they declare and where discovery placed them live beside them.
const shapes = new WeakMap<object, EntrypointShape>();
const bindings = new WeakMap<object, Binding>();
const owners = new WeakMap<Link, object>();

/** Declares a routable screen; the catalog that discovers its `entrypoint.ts` gives it an id and a surface. */
export function defineEntrypoint<
  P = undefined,
  Value = undefined,
  Deps = unknown,
  Facts = unknown,
>(
  options?: EntrypointOptions<P, Value, Deps, Facts>
): EntrypointDeclaration<P, Value>;
export function defineEntrypoint(
  options: EntrypointShape = {}
): EntrypointDeclaration<unknown, unknown> {
  const link = (params?: unknown): Link => {
    const binding = bindings.get(declaration);
    if (binding === undefined) {
      throw new EntrypointLinkBeforeDiscoveryError();
    }
    const created = createLink(binding.id, binding.surface, params);
    owners.set(created, declaration);
    return created;
  };
  const declaration: EntrypointDeclaration<unknown, unknown> = Object.freeze({
    is: (candidate: Link | null | undefined): candidate is Link =>
      candidate !== null &&
      candidate !== undefined &&
      owners.get(candidate) === declaration,
    kind: "entrypoint",
    link,
    uri: (params?: unknown) => {
      const text = locationText(link(params));
      if (text === null) {
        throw new EntrypointLinkWithoutIdentityError();
      }
      return text;
    },
  });
  // A copy: the catalog deep-freezes what it holds, and the caller's object stays theirs.
  shapes.set(declaration, Object.freeze({ ...options }));
  return declaration;
}

export const entrypointShape = (value: unknown): EntrypointShape | null =>
  typeof value === "object" && value !== null
    ? (shapes.get(value) ?? null)
    : null;

export const bindingOf = (declaration: object): Binding | null =>
  bindings.get(declaration) ?? null;

export const bindDeclaration = (
  declaration: object,
  binding: Binding
): void => {
  bindings.set(declaration, binding);
};

/** The declaration that made `link`, when one did. */
export const ownerOf = (link: Link): object | null => owners.get(link) ?? null;

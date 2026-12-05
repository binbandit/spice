import type { DefaultSurfaces, Surfaces } from "@/catalog/surfaces";

/**
 * Apps register their app once, and the React hooks type each slot from its `declareSurfaces` declaration:
 *
 * ```ts
 * declare module "@usespice/navigation" {
 *   interface Register {
 *     app: typeof app;
 *   }
 * }
 * ```
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- filled by module augmentation
export interface Register {}

/** The slots of a register's app, or just `workspace` and `overlay` while nothing is registered. */
export type SurfacesOf<R> = R extends {
  readonly app: {
    readonly catalog: { readonly surfaces: infer S extends Surfaces };
  };
}
  ? S
  : DefaultSurfaces;

/** The registered app's slots. */
export type RegisteredSurfaces = SurfacesOf<Register>;

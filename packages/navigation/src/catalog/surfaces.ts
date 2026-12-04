export type SlotKind = "single" | "stack";
export type Surfaces = Readonly<Record<string, SlotKind>>;

type SlotOptions<T, Slot extends string = string> = Readonly<
  Partial<Record<Slot, T>>
>;

export interface KeepPolicy {
  readonly max?: number;
  readonly idleMs?: number;
}

/** Options per slot, keyed by the slots `declareSurfaces` declares (plus `workspace` and `overlay`). */
export interface SurfaceOptions<Slot extends string = string> {
  /** How many recently shown links of a slot stay mounted as hidden layers. */
  readonly retain?: SlotOptions<number, Slot>;
  /** A slot keeps per-key memory of its content, keyed by what another slot shows. */
  readonly follow?: SlotOptions<Slot, Slot>;
  /** Keep-alive for the tiles of a slot: a count, or `{ max, idleMs }`. */
  readonly keep?: SlotOptions<number | KeepPolicy, Slot>;
  /** A slot covers others: opening one of them resets it to idle. */
  readonly covers?: SlotOptions<readonly Slot[], Slot>;
  /** `false` keeps a slot out of saved history. */
  readonly persist?: SlotOptions<boolean, Slot>;
}

interface ResolvedOptions {
  readonly retain: SlotOptions<number>;
  readonly follow: SlotOptions<string>;
  readonly keep: SlotOptions<KeepPolicy>;
  readonly covers: SlotOptions<readonly string[]>;
  readonly unsaved: readonly string[];
}

export const DEFAULT_SLOTS = ["workspace", "overlay"] as const;
const defaultSlotNames: readonly string[] = DEFAULT_SLOTS;

/** The slots every app has: both single. (A mapped type, so it reads as a `Surfaces` record.) */
export type DefaultSurfaces = Readonly<{
  workspace: "single";
  overlay: "single";
}>;

export const defaultSurfaces: DefaultSurfaces = Object.freeze({
  overlay: "single",
  workspace: "single",
});

/** What `declareSurfaces` returns: the declared slots beside the two default ones. */
export type DeclaredSurfaces<Kinds extends Surfaces> = Readonly<Kinds> &
  DefaultSurfaces;

const SLOT_NAME = /^[a-z][a-z0-9-]{0,31}$/u;
const SLOT_KINDS: readonly string[] = ["single", "stack"];
const RESERVED_NAMES = [
  "key",
  "recent",
  "pending",
  "history",
  "tiles",
  "cause",
];
const KEEP_FIELDS = new Set(["max", "idleMs"]);
const none: Readonly<Record<string, never>> = Object.freeze({});
const noSlots: readonly string[] = Object.freeze([]);

const declared = new WeakMap<Surfaces, ResolvedOptions>();

export const hasSlot = (surfaces: Surfaces, slot: string): boolean =>
  Object.hasOwn(surfaces, slot);

const checkSlotName = (slot: string, kind: unknown): void => {
  if (!SLOT_NAME.test(slot)) {
    throw new TypeError(`Slot name "${slot}" must match ${SLOT_NAME.source}`);
  }
  if (defaultSlotNames.includes(slot)) {
    throw new TypeError(
      `Slot "${slot}" is a default slot; declare only the slots beyond ${DEFAULT_SLOTS.join(" and ")}`
    );
  }
  if (RESERVED_NAMES.includes(slot)) {
    throw new TypeError(
      `Slot name "${slot}" is reserved; NavigationState and NavigationHistoryEntry hold ${RESERVED_NAMES.map((name) => `"${name}"`).join(", ")} beside the slots`
    );
  }
  if (typeof kind !== "string" || !SLOT_KINDS.includes(kind)) {
    throw new TypeError(
      `Slot "${slot}" has kind ${JSON.stringify(kind)}; a slot is ${SLOT_KINDS.map((name) => `"${name}"`).join(" or ")}`
    );
  }
};

const checkRetain = (retain: SlotOptions<number>, surfaces: Surfaces): void => {
  for (const [slot, count] of Object.entries(retain)) {
    if (!hasSlot(surfaces, slot)) {
      throw new TypeError(
        `retain names "${slot}", which is not a declared slot`
      );
    }
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
      throw new TypeError(
        `retain.${slot} is ${JSON.stringify(count)}; a retain count is a non-negative integer`
      );
    }
  }
};

const checkFollow = (follow: SlotOptions<string>, surfaces: Surfaces): void => {
  for (const [slot, followed] of Object.entries(follow)) {
    if (!hasSlot(surfaces, slot)) {
      throw new TypeError(
        `follow names "${slot}", which is not a declared slot`
      );
    }
    if (surfaces[slot] !== "single") {
      throw new TypeError(
        `follow.${slot} names a stack slot; only a single slot can follow`
      );
    }
    if (
      typeof followed !== "string" ||
      !hasSlot(surfaces, followed) ||
      followed === slot
    ) {
      throw new TypeError(
        `follow.${slot} is ${JSON.stringify(followed)}; a followed slot names another declared slot`
      );
    }
    if (Object.hasOwn(follow, followed)) {
      throw new TypeError(
        `follow.${slot} names "${followed}", which follows another slot; a followed slot cannot be followed`
      );
    }
  }
};

const keepField = (policy: object, field: string): number | undefined => {
  if (!(field in policy)) {
    return undefined;
  }
  const value: unknown = Object.getOwnPropertyDescriptor(policy, field)?.value;
  return typeof value === "number" ? value : Number.NaN;
};

const resolveKeep = (slot: string, input: number | KeepPolicy): KeepPolicy => {
  const policy: unknown = typeof input === "number" ? { max: input } : input;
  if (typeof policy !== "object" || policy === null || Array.isArray(policy)) {
    throw new TypeError(
      `keep.${slot} is ${JSON.stringify(input)}; keep takes a count or { max, idleMs }`
    );
  }
  for (const field of Object.keys(policy)) {
    if (!KEEP_FIELDS.has(field)) {
      throw new TypeError(
        `keep.${slot} has "${field}"; keep takes max and idleMs`
      );
    }
  }
  const max = keepField(policy, "max");
  const idleMs = keepField(policy, "idleMs");
  if (max === undefined && idleMs === undefined) {
    throw new TypeError(
      `keep.${slot} sets neither max nor idleMs; set one or both`
    );
  }
  if (max !== undefined && !(Number.isInteger(max) && max >= 0)) {
    throw new TypeError(
      `keep.${slot} has max ${JSON.stringify(max)}; max is a non-negative integer`
    );
  }
  if (idleMs !== undefined && !(Number.isFinite(idleMs) && idleMs >= 0)) {
    throw new TypeError(
      `keep.${slot} has idleMs ${JSON.stringify(idleMs)}; idleMs is a finite number of at least zero`
    );
  }
  return Object.freeze({
    ...(max === undefined ? {} : { max }),
    ...(idleMs === undefined ? {} : { idleMs }),
  });
};

const resolveAllKeep = (
  keep: SlotOptions<number | KeepPolicy>,
  surfaces: Surfaces
): SlotOptions<KeepPolicy> => {
  const resolved: Record<string, KeepPolicy> = {};
  for (const [slot, policy] of Object.entries(keep)) {
    if (!hasSlot(surfaces, slot)) {
      throw new TypeError(`keep names "${slot}", which is not a declared slot`);
    }
    if (policy !== undefined) {
      resolved[slot] = resolveKeep(slot, policy);
    }
  }
  return Object.freeze(resolved);
};

const resolveUnsaved = (
  persist: SlotOptions<boolean>,
  surfaces: Surfaces
): readonly string[] => {
  const unsaved: string[] = [];
  for (const [slot, saved] of Object.entries(persist)) {
    if (!hasSlot(surfaces, slot)) {
      throw new TypeError(
        `persist names "${slot}", which is not a declared slot`
      );
    }
    if (typeof saved !== "boolean") {
      throw new TypeError(
        `persist.${slot} is ${JSON.stringify(saved)}; persist takes a boolean`
      );
    }
    if (!saved) {
      unsaved.push(slot);
    }
  }
  return unsaved.length === 0 ? noSlots : Object.freeze(unsaved);
};

const resolveCovers = (
  covers: SlotOptions<readonly string[]>,
  surfaces: Surfaces
): SlotOptions<readonly string[]> => {
  const resolved: Record<string, readonly string[]> = {};
  for (const [slot, covered] of Object.entries(covers)) {
    if (!hasSlot(surfaces, slot)) {
      throw new TypeError(
        `covers names "${slot}", which is not a declared slot`
      );
    }
    if (!Array.isArray(covered)) {
      throw new TypeError(
        `covers.${slot} is ${JSON.stringify(covered)}; covers maps a slot to a list of slots`
      );
    }
    for (const other of covered) {
      if (
        typeof other !== "string" ||
        !hasSlot(surfaces, other) ||
        other === slot
      ) {
        throw new TypeError(
          `covers.${slot} lists ${JSON.stringify(other)}; a covering slot lists other declared slots`
        );
      }
    }
    resolved[slot] = Object.freeze([...covered]);
  }
  return Object.freeze(resolved);
};

/**
 * Declares the slots beyond `workspace` and `overlay` (both `single`), validating every option up front. The
 * returned kinds are frozen; the options stay attached to them.
 */
export function declareSurfaces<const Kinds extends Surfaces>(
  kinds: Kinds,
  options?: SurfaceOptions<(keyof Kinds & string) | keyof DefaultSurfaces>
): DeclaredSurfaces<Kinds>;
export function declareSurfaces(
  kinds: Surfaces,
  options: SurfaceOptions = {}
): Surfaces {
  for (const [slot, kind] of Object.entries(kinds)) {
    checkSlotName(slot, kind);
  }
  const surfaces: Surfaces = Object.freeze({ ...defaultSurfaces, ...kinds });
  const retain = options.retain ?? none;
  checkRetain(retain, surfaces);
  const follow = options.follow ?? none;
  checkFollow(follow, surfaces);
  const resolved: ResolvedOptions = {
    covers: resolveCovers(options.covers ?? none, surfaces),
    follow: Object.freeze({ ...follow }),
    keep: resolveAllKeep(options.keep ?? none, surfaces),
    retain: Object.freeze({ ...retain }),
    unsaved: resolveUnsaved(options.persist ?? none, surfaces),
  };
  declared.set(surfaces, resolved);
  return surfaces;
}

const optionsOf = (surfaces: Surfaces): ResolvedOptions | undefined =>
  declared.get(surfaces);

export const slotNames = (surfaces: Surfaces): readonly string[] =>
  Object.keys(surfaces);
export const retainOf = (surfaces: Surfaces, slot: string): number =>
  optionsOf(surfaces)?.retain[slot] ?? 0;
export const keepOf = (surfaces: Surfaces, slot: string): KeepPolicy | null =>
  optionsOf(surfaces)?.keep[slot] ?? null;
export const unsavedSlots = (surfaces: Surfaces): readonly string[] =>
  optionsOf(surfaces)?.unsaved ?? noSlots;

/** Following slots and the slot each one follows, in slot order. */
export const followersOf = (
  surfaces: Surfaces
): readonly (readonly [follower: string, followed: string])[] => {
  const follow = optionsOf(surfaces)?.follow ?? none;
  return slotNames(surfaces).flatMap((slot) => {
    const followed = Object.hasOwn(follow, slot) ? follow[slot] : undefined;
    return followed === undefined ? [] : [[slot, followed] as const];
  });
};

/** The slots that cover `slot` (opening something in `slot` resets them to idle). */
export const coveringSlots = (
  surfaces: Surfaces,
  slot: string
): readonly string[] => {
  const covers = optionsOf(surfaces)?.covers ?? none;
  return slotNames(surfaces).filter(
    (other) =>
      (Object.hasOwn(covers, other) ? covers[other] : undefined)?.includes(
        slot
      ) === true
  );
};

/** The prefix of a derived entrypoint id: `view` for the workspace, `overlay` for the overlay, else the slot. */
export const idPrefixOf = (slot: string): string =>
  slot === "workspace" ? "view" : slot;

/** A request for the handler of `ch`. `id` pairs it with its reply on the same link. */
export interface CallFrame {
  readonly k: "call";
  readonly id: number;
  readonly ch: string;
  readonly p: unknown;
}

/**
 * The answer to call `id`. With `ok: true`, `v` is the handler's envelope. With `ok: false` the call never
 * reached a handler (nobody serves the channel, or the transport handler threw) and `v` is an error string;
 * clients reject with it, which is what makes `@usespice/rpc` ask the probe channel what went wrong.
 */
export interface ReplyFrame {
  readonly k: "reply";
  readonly id: number;
  readonly ok: boolean;
  readonly v: unknown;
}

/** A broadcast on event channel `ch`. */
export interface EventFrame {
  readonly k: "event";
  readonly ch: string;
  readonly p: unknown;
}

export type Frame = CallFrame | ReplyFrame | EventFrame;

/** What one message on a link carries: a frame, or a batch of frames in send order. */
export type Message = Frame | readonly Frame[];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Ids are what a counter starting at 1 produces, and what a u64 on the Rust side accepts.
const isId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * Reads a frame, or `null` for anything that is not one; a link drops malformed frames instead of throwing.
 * A missing `p` or `v` reads as `undefined`, because JSON links drop undefined fields.
 */
export const parseFrame = (value: unknown): Frame | null => {
  if (!isRecord(value)) {
    return null;
  }
  const { ch, id, k, ok } = value;
  if (k === "call" && isId(id) && typeof ch === "string") {
    return { ch, id, k, p: value.p };
  }
  if (k === "reply" && isId(id) && typeof ok === "boolean") {
    return { id, k, ok, v: value.v };
  }
  if (k === "event" && typeof ch === "string") {
    return { ch, k, p: value.p };
  }
  return null;
};

/** The frames in one received message, lone or batched, without the malformed ones. */
export const framesOf = (message: unknown): Frame[] => {
  const entries: readonly unknown[] = Array.isArray(message)
    ? message
    : [message];
  const frames: Frame[] = [];
  for (const entry of entries) {
    const frame = parseFrame(entry);
    if (frame !== null) {
      frames.push(frame);
    }
  }
  return frames;
};

/** A lone frame goes bare; several go as a batch. */
export const messageOf = (frames: readonly Frame[]): Message =>
  frames.length === 1 && frames[0] !== undefined ? frames[0] : frames;

/** The reply text for a channel nobody serves (molten's wording, shared with the Rust server). */
export const missDetail = (channel: string): string =>
  `no handler for ${channel}`;

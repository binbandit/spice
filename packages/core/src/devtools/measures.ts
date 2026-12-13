import { brandedSymbol } from "@/brand";
import type { CommitKind } from "@/store/types";

export interface PublishMeasure {
  readonly kind: "publish";
  readonly store: string;
  readonly commit: CommitKind;
  readonly version: number;
  readonly listeners: number;
}

/** Recorded by `@usespice/rpc` clients; declared here so one sink serves the whole app. */
export interface RpcMeasure {
  readonly kind: "rpc";
  readonly edge: string;
  readonly method: string;
  readonly ok: boolean;
  readonly failureCode: string | null;
}

export type MeasureDetail = PublishMeasure | RpcMeasure;

export interface MeasureEntry {
  readonly startMs: number;
  readonly durationMs: number;
  readonly detail: MeasureDetail;
}

/** A timing sink for devtools (`createStores(..., { measures })`). */
export interface Measures {
  /** Set to false to skip publish timing, including both clock reads. */
  readonly active?: boolean;
  readonly now: () => number;
  readonly record: (entry: MeasureEntry) => void;
}

/** Stores expose this key so a registry can attach its sink to whatever a declaration created. */
export const attachMeasures = Symbol(brandedSymbol("store.attachMeasures"));

export interface Measurable {
  readonly [attachMeasures]: (measures: Measures) => void;
}

export const isMeasurable = (value: object): value is Measurable =>
  attachMeasures in value;

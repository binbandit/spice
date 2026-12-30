/** A resource read with nothing settled to show yet: the render suspends on `thenable`. */
export class PendingRead {
  readonly thenable: PromiseLike<unknown>;
  /** Stands for this read in what a render shows, without holding what the thenable settles with. */
  readonly result = { kind: "pending" } as const;

  constructor(thenable: PromiseLike<unknown>) {
    this.thenable = thenable;
  }
}

/** A resource read with nothing settled to show yet: the render suspends on `thenable`. */
export class PendingRead {
  readonly thenable: PromiseLike<unknown>;

  constructor(thenable: PromiseLike<unknown>) {
    this.thenable = thenable;
  }
}

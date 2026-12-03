/** `push` and `pop` work on stack slots only. */
export class StackSlotError extends TypeError {
  override readonly name = "StackSlotError";

  constructor(slot: string) {
    super(
      `Slot "${slot}" is a single slot; push and pop need a stack slot, declared with declareSurfaces({ ${slot}: "stack" })`
    );
  }
}

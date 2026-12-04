export class RekeyWithoutFollowError extends TypeError {
  override readonly name = "RekeyWithoutFollowError";

  constructor(slot: string) {
    super(
      `Slot "${slot}" follows no slot; rekey moves the memory of a slot declared with declareSurfaces({ … }, { follow })`
    );
  }
}

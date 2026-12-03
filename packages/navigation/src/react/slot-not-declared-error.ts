import { PRODUCT } from "@/brand";

export class SlotNotDeclaredError extends Error {
  override readonly name = "SlotNotDeclaredError";
  readonly slot: string;

  constructor(slot: string) {
    super(
      `<${PRODUCT}.Slot name="${slot}"> names a slot the catalog's surfaces do not declare; add it with declareSurfaces`
    );
    this.slot = slot;
  }
}

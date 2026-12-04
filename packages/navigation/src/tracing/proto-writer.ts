/** Protocol Buffers wire format, just the field kinds OTLP traces use. */
export class ProtoWriter {
  readonly #bytes: number[] = [];

  /** A nested message or bytes or a string: tag, length, body. */
  bytes(field: number, body: Uint8Array): this {
    this.#tag(field, 2);
    this.#varint(body.length);
    for (const byte of body) {
      this.#bytes.push(byte);
    }
    return this;
  }

  string(field: number, value: string): this {
    return this.bytes(field, new TextEncoder().encode(value));
  }

  message(field: number, body: ProtoWriter): this {
    return this.bytes(field, body.finish());
  }

  varint(field: number, value: number): this {
    this.#tag(field, 0);
    this.#varint(value);
    return this;
  }

  bool(field: number, value: boolean): this {
    return this.varint(field, value ? 1 : 0);
  }

  fixed64(field: number, value: bigint): this {
    this.#tag(field, 1);
    const view = new DataView(new ArrayBuffer(8));
    view.setBigUint64(0, value, true);
    this.#push(view);
    return this;
  }

  double(field: number, value: number): this {
    this.#tag(field, 1);
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value, true);
    this.#push(view);
    return this;
  }

  finish(): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(this.#bytes);
  }

  #tag(field: number, wireType: number): void {
    this.#varint(field * 8 + wireType);
  }

  #varint(value: number): void {
    let rest = value;
    while (rest >= 0x80) {
      this.#bytes.push((rest % 0x80) + 0x80);
      rest = Math.floor(rest / 0x80);
    }
    this.#bytes.push(rest);
  }

  #push(view: DataView): void {
    for (let index = 0; index < view.byteLength; index += 1) {
      this.#bytes.push(view.getUint8(index));
    }
  }
}

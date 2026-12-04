/** A record that copies itself on the first write, so state nothing changed keeps its identity. */
export class Draft<T> {
  readonly #base: Readonly<Record<string, T>>;
  #copy: Record<string, T> | null = null;

  constructor(base: Readonly<Record<string, T>>) {
    this.#base = base;
  }

  get(key: string): T | undefined {
    const source = this.#copy ?? this.#base;
    return Object.hasOwn(source, key) ? source[key] : undefined;
  }

  set(key: string, value: T): void {
    this.#copy ??= { ...this.#base };
    this.#copy[key] = value;
  }

  /** The base itself when nothing was written. */
  done(): Readonly<Record<string, T>> {
    return this.#copy ?? this.#base;
  }
}

/** `link()` was called on a declaration no catalog has discovered yet, so it has no id or surface. */
export class EntrypointLinkBeforeDiscoveryError extends Error {
  constructor() {
    super("Entrypoint links are available after catalog discovery");
    this.name = "EntrypointLinkBeforeDiscoveryError";
  }
}

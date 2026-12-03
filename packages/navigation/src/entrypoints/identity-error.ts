/** `uri()` was given params that are not plain data, so the link has no location text. */
export class EntrypointLinkWithoutIdentityError extends Error {
  constructor() {
    super("A location text needs params that are plain data");
    this.name = "EntrypointLinkWithoutIdentityError";
  }
}

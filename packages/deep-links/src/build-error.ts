/** `buildUrl` was asked for a URL its route does not allow. */
export class DeepLinkBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeepLinkBuildError";
  }
}

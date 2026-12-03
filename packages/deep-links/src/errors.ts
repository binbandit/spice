/** A surface or route declaration that cannot describe a strict URL grammar. */
export class DeepLinkDeclarationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeepLinkDeclarationError";
  }
}

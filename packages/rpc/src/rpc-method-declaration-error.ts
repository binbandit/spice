/** A method declaration that cannot validate its arguments (a field that is not an rpc validator). */
export class RpcMethodDeclarationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RpcMethodDeclarationError";
  }
}

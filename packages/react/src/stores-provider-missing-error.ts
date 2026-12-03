/** A declaration was read by a component with no `<StoresProvider>` above it. */
export class StoresProviderMissingError extends Error {
  constructor(store: string) {
    super(`store "${store}" was read outside a <StoresProvider>`);
    this.name = "StoresProviderMissingError";
  }
}

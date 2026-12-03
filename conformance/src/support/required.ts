import { impl } from "@/support/harness";

/** A phase-2 API of the implementation under test, failing the importing test file clearly when it is missing. */
export const required = <Api>(api: Api | undefined, name: string): Api => {
  if (api === undefined) {
    throw new Error(
      `the ${impl.name} implementation does not provide ${name} yet`
    );
  }
  return api;
};

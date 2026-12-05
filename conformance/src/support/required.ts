import { impl } from "@/support/harness";

/** Asserts an API area is provided by the implementation under test, failing clearly when missing. */
export const required = <Api>(api: Api | undefined, name: string): Api => {
  if (api === undefined) {
    throw new Error(
      `the ${impl.name} implementation does not provide ${name} yet`
    );
  }
  return api;
};

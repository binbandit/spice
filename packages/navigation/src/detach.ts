const ignore = (): undefined => undefined;

/**
 * Lets `work` run on its own. Whatever can fail in it is reported where it happens (entrypoint errors, a boundary),
 * so a rejection reaching here is dropped instead of surfacing as unhandled.
 */
export const detach = (work: PromiseLike<unknown>): void => {
  Promise.resolve(work).catch(ignore);
};

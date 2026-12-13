import { RENDER_TRACE_HOOK_STUB, RENDER_TRACE_SESSION } from "@/brand";
import { validateSampleRate } from "@/tracing/session";

const hookKey = "__REACT_DEVTOOLS_GLOBAL_HOOK__";
const noop = (): undefined => undefined;

/** Install before React initializes. A real DevTools hook always retains ownership of the renderer. */
export const installRenderTraceHookStub = (
  host: object = globalThis,
  sampleRate: number
): void => {
  validateSampleRate(sampleRate);
  Object.defineProperty(host, RENDER_TRACE_SESSION, {
    configurable: true,
    writable: true,
    value: Object.freeze({ sampleRate }),
  });
  const existing: unknown = Reflect.get(host, hookKey);
  if (existing !== undefined && existing !== null) {
    return;
  }
  const renderers = new Map<number, unknown>();
  let next = 0;
  Object.defineProperty(host, hookKey, {
    configurable: true,
    enumerable: true,
    writable: true,
    value: {
      [RENDER_TRACE_HOOK_STUB]: true,
      renderers,
      supportsFiber: true,
      inject: (renderer: unknown) => {
        next += 1;
        renderers.set(next, renderer);
        return next;
      },
      onScheduleFiberRoot: noop,
      onCommitFiberRoot: noop,
      onCommitFiberUnmount: noop,
      onPostCommitFiberRoot: noop,
    },
  });
};

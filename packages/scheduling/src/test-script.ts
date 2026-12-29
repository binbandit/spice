// A script with nothing but one policy to keep it going, for process.test.ts: prints each step as a line.
import { createTaskBoundaryPolicy } from "@/boundary";
import { createCadencePolicy } from "@/cadence";
import { createDeadlinePolicy } from "@/deadline";
import { createRetryPolicy } from "@/retry";

/** Far longer than the test waits, so a script that holds its process open is caught. */
const TOO_LONG_MS = 60_000;

const print = (line: string) => process.stdout.write(`${line}\n`);

const backoff = (delayMs: number) =>
  ({ initialDelayMs: delayMs, maxDelayMs: delayMs, name: "script" }) as const;

const failUntil =
  (successfulAttempt: number) =>
  async (attempt: number): Promise<string> => {
    print(`attempt ${attempt}`);
    if (attempt < successfulAttempt) {
      throw new Error("offline");
    }
    return "done";
  };

/** Work that never settles and holds nothing open. */
const hang = (): Promise<string> => {
  print("working");
  return Promise.withResolvers<string>().promise;
};

const deadline = (timeoutMs: number) =>
  ({ name: "script", timeoutMs }) as const;

/** Aborts once the script has settled into whatever it waits for. */
const abortSoon = (): AbortSignal => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error("stopped")), 20);
  return controller.signal;
};

const taskBoundary = createTaskBoundaryPolicy({
  boundary: "task",
  name: "script",
});

const scenarios: Readonly<Record<string, () => Promise<unknown>>> = {
  "abort-during-wait": () =>
    createRetryPolicy({
      ...backoff(TOO_LONG_MS),
      mode: "until-signal",
    }).runWithRetry(failUntil(2), abortSoon()),
  "cadence-backoff": () =>
    createCadencePolicy({
      intervalMs: 1,
      name: "script.poll",
      retry: createRetryPolicy({
        ...backoff(TOO_LONG_MS),
        mode: "until-signal",
      }),
    }).start(() => failUntil(2)(1)).stopped,
  "deadline-aborted": () =>
    createDeadlinePolicy(deadline(TOO_LONG_MS)).run(hang, abortSoon()),
  "deadline-in-retry": () =>
    createRetryPolicy({ ...backoff(20), maxAttempts: 2 }).runWithRetry(() =>
      createDeadlinePolicy(deadline(20)).run(hang)
    ),
  "deadline-met": () =>
    createDeadlinePolicy(deadline(TOO_LONG_MS)).run(() => "done"),
  "deadline-opted-out": () =>
    createDeadlinePolicy({
      ...deadline(TOO_LONG_MS),
      keepEventLoopAlive: false,
    }).run(hang),
  "deadline-passed": () => createDeadlinePolicy(deadline(20)).run(hang),
  exhausted: () =>
    createRetryPolicy({ ...backoff(20), maxAttempts: 2 }).runWithRetry(
      failUntil(3)
    ),
  "max-attempts": () =>
    createRetryPolicy({ ...backoff(20), maxAttempts: 3 }).runWithRetry(
      failUntil(3)
    ),
  "opted-out": () =>
    createRetryPolicy({
      ...backoff(TOO_LONG_MS),
      keepEventLoopAlive: false,
      maxAttempts: 3,
    }).runWithRetry(failUntil(2)),
  "task-armed": () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    taskBoundary.arm(() => resolve("ran"));
    return promise;
  },
  "task-settled": async () => {
    await taskBoundary.settled();
    return "settled";
  },
  "until-signal": () =>
    createRetryPolicy({ ...backoff(20), mode: "until-signal" }).runWithRetry(
      failUntil(3),
      new AbortController().signal
    ),
};

const run = async () => {
  try {
    print(String(await scenarios[process.argv[2] ?? ""]?.()));
  } catch (error) {
    print(String(error));
    process.exitCode = 1;
  }
};

void run();

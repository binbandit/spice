// Which pending policies keep their process alive, in real Bun and Node processes with nothing else to do.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let outdir = "";

beforeAll(async () => {
  outdir = await mkdtemp(path.join(tmpdir(), "scheduling-script-"));
  // Bundled because Node resolves neither TypeScript nor the `@/` alias.
  await Bun.build({
    entrypoints: [path.join(import.meta.dir, "test-script.ts")],
    naming: "script.mjs",
    outdir,
    target: "node",
  });
});

afterAll(() => rm(outdir, { force: true, recursive: true }));

const STUCK_MS = 10_000;

describe.each(["bun", "node"])("in a %s script", (runtime) => {
  test.each([
    [
      "max-attempts",
      "the retries run to their success",
      ["attempt 1", "attempt 2", "attempt 3", "done"],
      0,
    ],
    [
      "until-signal",
      "so do an until-signal policy's",
      ["attempt 1", "attempt 2", "attempt 3", "done"],
      0,
    ],
    [
      "exhausted",
      "running out of attempts reaches the caller",
      [
        "attempt 1",
        "attempt 2",
        "RetryExhaustedError: Retry exhausted for script after 2 attempts",
      ],
      1,
    ],
    [
      "abort-during-wait",
      "aborting a long wait lets the process exit at once",
      ["attempt 1", "Error: stopped"],
      1,
    ],
    [
      "opted-out",
      "keepEventLoopAlive: false lets the process exit during the wait",
      ["attempt 1"],
      0,
    ],
    [
      "cadence-backoff",
      "a cadence's backoff does not hold the process open",
      ["attempt 1"],
      0,
    ],
    [
      "deadline-passed",
      "work that hangs on nothing rejects at the deadline",
      ["working", "DeadlineExceededError: Deadline exceeded for script"],
      1,
    ],
    [
      "deadline-in-retry",
      "a hung attempt reaches its deadline and is retried",
      [
        "working",
        "working",
        "RetryExhaustedError: Retry exhausted for script after 2 attempts",
      ],
      1,
    ],
    [
      "deadline-met",
      "work that settles early does not wait out the deadline",
      ["done"],
      0,
    ],
    [
      "deadline-aborted",
      "aborting hung work lets the process exit at once",
      ["working", "Error: stopped"],
      1,
    ],
    [
      "deadline-opted-out",
      "keepEventLoopAlive: false lets the process exit before the deadline",
      ["working"],
      0,
    ],
    ["task-armed", "work armed on a task boundary runs", ["ran"], 0],
    ["task-settled", "a task boundary settles", ["settled"], 0],
  ] as const)(
    "%s: %s",
    async (scenario, _outcome, lines, exitCode) => {
      const child = Bun.spawn(
        [runtime, path.join(outdir, "script.mjs"), scenario],
        // Killed when it is still waiting, which fails the exit code.
        { stderr: "inherit", stdout: "pipe", timeout: STUCK_MS }
      );
      const output = await Bun.readableStreamToText(child.stdout);
      expect(output.trim().split("\n")).toEqual([...lines]);
      expect(await child.exited).toBe(exitCode);
    },
    STUCK_MS * 2
  );
});

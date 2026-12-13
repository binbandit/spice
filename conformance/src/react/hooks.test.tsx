// The synchronization hooks Spice exports: committed callbacks and effect couplings.
// Their hidden-Activity behavior is React 19.3's: layout and passive effects unmount, insertion effects stay.

import { describe, expect, test } from "bun:test";

import { screen } from "@testing-library/react";
import { useLayoutEffect } from "react";

import { Gate } from "@/support/gate";
import { impl } from "@/support/harness";
import { actOn, renderInAct } from "@/support/render";

const {
  useCommittedCallback,
  useExternalCoupling,
  useKeyedCoupling,
  useRenderCommitted,
  useVisibleCoupling,
  useVisibleKeyedCoupling,
} = impl.react;

/** Effects with stable identities that log their setup and cleanup under a label. */
const loggedEffect = (log: string[], label: string) => () => {
  log.push(`${label}:setup`);
  return () => {
    log.push(`${label}:cleanup`);
  };
};

const CouplingProbe = ({ effect }: { readonly effect: () => () => void }) => {
  useExternalCoupling(effect);
  return null;
};

describe("couplings", () => {
  test("useVisibleCoupling runs at layout time, before useExternalCoupling's passive effect", async () => {
    const log: string[] = [];
    const layout = loggedEffect(log, "visible");
    const passive = loggedEffect(log, "external");
    const Probe = () => {
      useExternalCoupling(passive);
      useVisibleCoupling(layout);
      return null;
    };
    const { unmount } = await renderInAct(<Probe />);
    expect(log).toEqual(["visible:setup", "external:setup"]);
    unmount();
    expect(log).toEqual([
      "visible:setup",
      "external:setup",
      "visible:cleanup",
      "external:cleanup",
    ]);
  });

  test("a coupling re-runs only when its effect identity changes", async () => {
    const log: string[] = [];
    const first = loggedEffect(log, "first");
    const second = loggedEffect(log, "second");
    const { rerender } = await renderInAct(<CouplingProbe effect={first} />);
    await actOn(() => rerender(<CouplingProbe effect={first} />));
    expect(log).toEqual(["first:setup"]);
    await actOn(() => rerender(<CouplingProbe effect={second} />));
    expect(log).toEqual(["first:setup", "first:cleanup", "second:setup"]);
  });

  test("a hidden Activity tears down both couplings, and showing it again sets them up again", async () => {
    const log: string[] = [];
    const layout = loggedEffect(log, "visible");
    const passive = loggedEffect(log, "external");
    const Probe = () => {
      useVisibleCoupling(layout);
      useExternalCoupling(passive);
      return <span>probe</span>;
    };
    const { rerender } = await renderInAct(
      <Gate mode="visible">
        <Probe />
      </Gate>
    );
    log.length = 0;
    await actOn(() =>
      rerender(
        <Gate mode="hidden">
          <Probe />
        </Gate>
      )
    );
    expect(log.toSorted()).toEqual(["external:cleanup", "visible:cleanup"]);
    log.length = 0;
    await actOn(() =>
      rerender(
        <Gate mode="visible">
          <Probe />
        </Gate>
      )
    );
    expect(log).toEqual(["visible:setup", "external:setup"]);
  });
});

const KeyedProbe = ({
  id,
  layout,
  passive,
}: {
  readonly id: number;
  readonly layout: (id: number) => void | (() => void);
  readonly passive: (id: number) => void | (() => void);
}) => {
  useKeyedCoupling(id, passive);
  useVisibleKeyedCoupling(id, layout);
  return null;
};

describe("keyed couplings", () => {
  test("layout runs before passive and both clean up once per key, hide and unmount", async () => {
    const log: string[] = [];
    const layout = (key: number) => loggedEffect(log, `layout:${key}`)();
    const passive = (key: number) => loggedEffect(log, `passive:${key}`)();
    const view = (mode: "visible" | "hidden", id: number) => (
      <Gate mode={mode}>
        <KeyedProbe id={id} layout={layout} passive={passive} />
      </Gate>
    );
    const { rerender, unmount } = await renderInAct(view("visible", 1));
    await actOn(() => rerender(view("visible", 1)));
    expect(log.splice(0)).toEqual(["layout:1:setup", "passive:1:setup"]);
    await actOn(() => rerender(view("visible", 2)));
    expect(log.splice(0)).toEqual([
      "layout:1:cleanup",
      "layout:2:setup",
      "passive:1:cleanup",
      "passive:2:setup",
    ]);
    await actOn(() => rerender(view("hidden", 2)));
    expect(log.splice(0)).toEqual(["layout:2:cleanup", "passive:2:cleanup"]);
    await actOn(() => rerender(view("hidden", 3)));
    await actOn(() => rerender(view("visible", 3)));
    expect(log.splice(0)).toEqual(["layout:3:setup", "passive:3:setup"]);
    unmount();
    expect(log).toEqual(["layout:3:cleanup", "passive:3:cleanup"]);
  });

  test("changing run with the same key replaces the previous coupling", async () => {
    const log: string[] = [];
    const first = (key: number) => loggedEffect(log, String(key))();
    const second = (key: number) => {
      log.push(`new:${key}`);
    };
    const { rerender } = await renderInAct(
      <KeyedProbe id={1} layout={first} passive={first} />
    );
    await actOn(() =>
      rerender(<KeyedProbe id={1} layout={second} passive={second} />)
    );
    expect(log).toEqual([
      "1:setup",
      "1:setup",
      "1:cleanup",
      "new:1",
      "1:cleanup",
      "new:1",
    ]);
  });
});

describe("committed callbacks and commits", () => {
  test("useCommittedCallback keeps one identity and calls the latest committed function", async () => {
    const seen: (() => string)[] = [];
    const Probe = ({ label }: { readonly label: string }) => {
      const read = useCommittedCallback(() => label);
      useLayoutEffect(() => {
        seen.push(read);
      });
      return <span>{label}</span>;
    };
    const { rerender } = await renderInAct(<Probe label="a" />);
    expect(seen[0]?.()).toBe("a");
    await actOn(() => rerender(<Probe label="b" />));
    expect(screen.getByText("b")).toBeTruthy();
    expect(seen[1]).toBe(seen[0]);
    expect(seen[1]?.()).toBe("b");
  });

  test("useRenderCommitted runs after every commit of its component", async () => {
    const log: string[] = [];
    const Probe = ({ label }: { readonly label: string }) => {
      useRenderCommitted(() => {
        log.push(label);
      });
      return null;
    };
    const { rerender } = await renderInAct(<Probe label="a" />);
    await actOn(() => rerender(<Probe label="b" />));
    await actOn(() => rerender(<Probe label="b" />));
    expect(log).toEqual(["a", "b", "b"]);
  });
});

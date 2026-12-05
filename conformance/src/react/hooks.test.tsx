// The synchronization hooks Spice exports: committed callbacks and effect couplings (spec 2.7 module table, 3.4).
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
  useRenderCommitted,
  useVisibleCoupling,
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

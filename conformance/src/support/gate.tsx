import { Activity } from "react";
import type { ReactNode } from "react";

/** An `<Activity>` boundary whose mode a test flips between renders. */
export const Gate = ({
  mode,
  children,
}: {
  readonly mode: "visible" | "hidden";
  readonly children: ReactNode;
}) => <Activity mode={mode}>{children}</Activity>;

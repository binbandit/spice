// The parts every stage of the sortie shares: its header (stage number, name, title, the README's words) and
// its manifest, the packages that do the work shown in it.
import Link from "next/link";
import type { ReactNode } from "react";

import { RichText } from "@/components/home/rich-text";
import { routeOf } from "@/lib/markdown";
import type { PackageRow } from "@/lib/readme";

export const StageHeader = ({
  children,
  id,
  name,
  stage,
  title,
}: {
  readonly children?: ReactNode;
  readonly id: string;
  readonly name: string;
  readonly stage: number;
  readonly title: string;
}) => (
  <header className="stage-header">
    <p className="hud-label stage-mark">
      <span className="stage-number">{String(stage).padStart(2, "0")}</span>
      <span>{name}</span>
    </p>
    <h2 className="stage-title" id={id}>
      {title}
    </h2>
    {children === undefined ? null : (
      <div className="stage-lede">{children}</div>
    )}
  </header>
);

export const Manifest = ({
  rows,
}: {
  readonly rows: readonly (PackageRow | undefined)[];
}) => (
  <ul className="manifest">
    {rows.map((row) =>
      row === undefined ? null : (
        <li key={row.folder}>
          <Link className="manifest-item" href={routeOf(row.folder) ?? "/docs"}>
            <span className="manifest-name">{row.names.join(", ")}</span>
            <span className="manifest-summary">
              <RichText spans={row.summary} />
            </span>
          </Link>
        </li>
      )
    )}
  </ul>
);

import type { ReactNode } from "react";

import { Diamond } from "@/components/home/icons";

/** A section's opening: the grain, its number, its title, and the sentence under it. */
export const SectionHead = ({
  children,
  id,
  large = false,
  number,
  title,
}: {
  readonly children: ReactNode;
  /** The heading's id, which the section is labelled by. */
  readonly id: string;
  /** The longer sentences read a size up. */
  readonly large?: boolean;
  readonly number: number;
  readonly title: string;
}) => (
  <>
    <div className="section-head">
      <span className="section-diamond">
        <Diamond />
      </span>
      <span className="section-num">/{String(number).padStart(2, "0")}</span>
      <h2 className="section-title" id={id}>
        {title}
      </h2>
    </div>
    <p className={large ? "section-subtitle lg-sub" : "section-subtitle"}>
      {children}
    </p>
  </>
);

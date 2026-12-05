// The top of a docs page, in the landing's section voice: the grain, the page's place in the sidebar's reading
// order and its section, then the title.
import { DocsTitle } from "fumadocs-ui/layouts/docs/page";

import { Diamond } from "@/components/home/icons";

export const PageHead = ({
  place,
  title,
}: {
  readonly place: { readonly section: string; readonly index: number };
  readonly title: string;
}) => (
  <header className="docs-head">
    <p className="docs-head-place">
      <span className="docs-head-diamond">
        <Diamond />
      </span>
      <span className="docs-head-num">
        /{String(place.index).padStart(2, "0")}
      </span>
      <span>{place.section}</span>
    </p>
    <DocsTitle className="docs-title">{title}</DocsTitle>
  </header>
);

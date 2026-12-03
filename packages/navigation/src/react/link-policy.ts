import type { MouseEvent } from "react";

import type { Disposition } from "@/entrypoints/types";
import type { Link } from "@/links/link";

/** How `<Link>` maps links to URLs and clicks to opens. */
export interface LinkPolicy {
  /** The `href` a link renders (an app URL); the location text otherwise. */
  readonly toUrl?: (link: Link) => string | null;
  /** The link an `href` stands for; a `<Link href>` that maps to none opens externally. */
  readonly fromUrl?: (href: string) => Link | null;
  readonly openExternal?: (
    url: string,
    context: { readonly disposition: Disposition }
  ) => void;
  /** Who handles a modified click: the browser (new tab) or the app. Default: the browser when `toUrl` mapped it. */
  readonly modifiedClick?: (context: {
    readonly to: Link | null;
    readonly href: string;
    readonly event: MouseEvent;
  }) => "browser" | "app";
  /** The disposition of a click (`here` when absent). */
  readonly disposition?: (event: MouseEvent) => Disposition;
}

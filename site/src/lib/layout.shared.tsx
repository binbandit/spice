import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

import { SpiceMark, SpiceWordmark } from "@/components/mark";
import { githubUrl } from "@/lib/shared";

// The docs' title link carries the same lockup as the landing's nav (components/home/brand-link.tsx).
export const baseOptions = (): BaseLayoutProps => ({
  githubUrl,
  nav: {
    title: (
      <span aria-label="Spice" className="flex items-center gap-2">
        <SpiceMark className="spice-mark h-[21px] w-auto" />
        <SpiceWordmark className="spice-wordmark h-4 w-auto" />
      </span>
    ),
  },
});

import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

import { OrniMark, OrniWordmark } from "@/components/mark";
import { githubUrl } from "@/lib/shared";

export const baseOptions = (): BaseLayoutProps => ({
  githubUrl,
  nav: {
    title: (
      <span className="flex items-center gap-2" aria-label="Orni">
        <OrniMark className="text-fd-primary size-6" />
        <OrniWordmark className="text-fd-foreground h-[0.95rem] w-auto" />
      </span>
    ),
  },
});

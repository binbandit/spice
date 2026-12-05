import { Spice } from "@usespice/navigation";

import type { App } from "@/app/app";
import { Home } from "@/app/home";
import { Shell } from "@/app/shell";

export const Root = ({ app }: { readonly app: App }) => (
  <Spice.Root app={app} home={Home}>
    <Shell>
      <Spice.Workspace />
    </Shell>
    <Spice.Overlay />
  </Spice.Root>
);

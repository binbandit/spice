import { Orni } from "@orni/navigation";

import type { App } from "@/app/app";
import { Home } from "@/app/home";
import { Shell } from "@/app/shell";

export const Root = ({ app }: { readonly app: App }) => (
  <Orni.Root app={app} home={Home}>
    <Shell>
      <Orni.Workspace />
    </Shell>
    <Orni.Overlay />
  </Orni.Root>
);

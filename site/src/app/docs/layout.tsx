import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";

import { SidebarDune } from "@/components/docs/sidebar-dune";
import { baseOptions } from "@/lib/layout.shared";
import { source } from "@/lib/source";

const Layout = ({ children }: { readonly children: ReactNode }) => (
  <DocsLayout
    sidebar={{ footer: <SidebarDune /> }}
    tree={source.getPageTree()}
    {...baseOptions()}
  >
    {children}
  </DocsLayout>
);

export default Layout;

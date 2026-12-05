import { HomeLayout } from "fumadocs-ui/layouts/home";
import type { ReactNode } from "react";

import { baseOptions } from "@/lib/layout.shared";

const Layout = ({ children }: { readonly children: ReactNode }) => (
  <HomeLayout
    {...baseOptions()}
    nav={{ ...baseOptions().nav, transparentMode: "top" }}
    links={[
      { active: "nested-url", text: "Docs", url: "/docs" },
      { text: "Packages", url: "/docs/packages/core" },
    ]}
  >
    {children}
  </HomeLayout>
);

export default Layout;

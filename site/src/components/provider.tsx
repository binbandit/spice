"use client";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { ReactNode } from "react";

import SpiceSearchDialog from "@/components/search";

// Dark first: the site opens at night until a reader picks the light theme.
export const Provider = ({ children }: { readonly children: ReactNode }) => (
  <RootProvider
    search={{ SearchDialog: SpiceSearchDialog }}
    theme={{ defaultTheme: "dark" }}
  >
    {children}
  </RootProvider>
);

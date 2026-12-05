"use client";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { ReactNode } from "react";

import OrniSearchDialog from "@/components/search";

export const Provider = ({ children }: { readonly children: ReactNode }) => (
  <RootProvider search={{ SearchDialog: OrniSearchDialog }}>
    {children}
  </RootProvider>
);

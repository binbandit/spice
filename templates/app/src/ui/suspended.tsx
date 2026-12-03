import { Suspense } from "react";
import type { ReactNode } from "react";

/** A Suspense boundary with the app's quiet loading placeholder. */
export const Suspended = ({ children }: { readonly children: ReactNode }) => (
  <Suspense
    fallback={<p className="text-muted px-2 py-1.5 text-sm">Loading…</p>}
  >
    {children}
  </Suspense>
);

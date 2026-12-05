import type { Metadata, Viewport } from "next";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import type { ReactNode } from "react";

import { Provider } from "@/components/provider";
import { basePath, tagline } from "@/lib/shared";

import "./global.css";

// Archivo carries both voices: its expanded width for headings, its normal width for reading.
const archivo = Archivo({
  axes: ["wdth"],
  subsets: ["latin"],
  variable: "--font-archivo",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-plex-mono",
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  description: `${tagline} Demand-driven stores, typed RPC edges and file-based navigation for React 19.`,
  icons: {
    icon: [
      { type: "image/svg+xml", url: `${basePath}/brand/orni-mark.svg` },
      {
        sizes: "32x32",
        type: "image/png",
        url: `${basePath}/brand/favicon-32.png`,
      },
      {
        sizes: "16x16",
        type: "image/png",
        url: `${basePath}/brand/favicon-16.png`,
      },
    ],
  },
  metadataBase: new URL("https://binbandit.github.io"),
  title: { default: "Orni", template: "%s | Orni" },
};

export const viewport: Viewport = {
  themeColor: [
    { color: "#ffffff", media: "(prefers-color-scheme: light)" },
    { color: "#0d1117", media: "(prefers-color-scheme: dark)" },
  ],
};

const RootLayout = ({ children }: { readonly children: ReactNode }) => (
  <html
    className={`${archivo.variable} ${plexMono.variable}`}
    lang="en"
    suppressHydrationWarning
  >
    <body className="flex min-h-screen flex-col font-sans antialiased">
      <Provider>{children}</Provider>
    </body>
  </html>
);

export default RootLayout;

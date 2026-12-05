import type { Metadata, Viewport } from "next";
import { Anybody, Instrument_Sans, Martian_Mono } from "next/font/google";
import type { ReactNode } from "react";

import { Provider } from "@/components/provider";
import { basePath, tagline } from "@/lib/shared";

import "./global.css";

// Three voices: Anybody at its widest for the monumental display, Instrument Sans for reading, and Martian
// Mono for the instruments and the code. Anybody and Martian Mono bring their own fallbacks (global.css):
// next/font sizes one Arial for each at its normal width, far off the widths the site sets, so headlines and
// paragraphs with code would rewrap when the fonts arrived. Anybody also blocks instead of swapping, so its
// stretched stand-in never shows.
const anybody = Anybody({
  adjustFontFallback: false,
  axes: ["wdth"],
  display: "block",
  subsets: ["latin"],
  variable: "--font-anybody",
});
const instrument = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument",
});
const martian = Martian_Mono({
  adjustFontFallback: false,
  axes: ["wdth"],
  subsets: ["latin"],
  variable: "--font-martian",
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
    { color: "#f8f1e4", media: "(prefers-color-scheme: light)" },
    { color: "#12142a", media: "(prefers-color-scheme: dark)" },
  ],
};

const RootLayout = ({ children }: { readonly children: ReactNode }) => (
  <html
    className={`${anybody.variable} ${instrument.variable} ${martian.variable}`}
    lang="en"
    suppressHydrationWarning
  >
    <body className="flex min-h-screen flex-col font-sans antialiased">
      <Provider>{children}</Provider>
    </body>
  </html>
);

export default RootLayout;

import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import type { ReactNode } from "react";

import { Provider } from "@/components/provider";
import { basePath, siteOrigin, siteUrl, tagline } from "@/lib/shared";

import "./global.css";

// Inter for reading, Geist Mono for code and every label that names a thing in code. Neither gets next/font's
// metric-matched Arial stand-in: glyphs outside the latin subset (the → in the links) fall through to the system
// font, as global.css's stacks intend, instead of to Arial.
const inter = Inter({
  adjustFontFallback: false,
  subsets: ["latin"],
  variable: "--font-inter",
  weight: ["400", "700"],
});
const geistMono = Geist_Mono({
  adjustFontFallback: false,
  subsets: ["latin"],
  variable: "--font-geist-mono",
  weight: ["400", "700"],
});

const description = `${tagline} Demand-driven stores, typed RPC edges and file-based navigation for React 19.`;
const ogImage = {
  alt: `Spice - ${tagline}`,
  height: 630,
  url: `${basePath}/brand/spice-og.png`,
  width: 1200,
};

export const metadata: Metadata = {
  description,
  icons: {
    icon: [
      { type: "image/svg+xml", url: `${basePath}/brand/spice-mark.svg` },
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
  metadataBase: new URL(siteOrigin),
  openGraph: {
    description,
    images: [ogImage],
    siteName: "Spice",
    title: "Spice",
    type: "website",
    url: `${siteUrl}/`,
  },
  title: { default: "Spice", template: "%s | Spice" },
  twitter: {
    card: "summary_large_image",
    description,
    images: [ogImage.url],
    title: "Spice",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { color: "#f6f4f2", media: "(prefers-color-scheme: light)" },
    { color: "#0a0808", media: "(prefers-color-scheme: dark)" },
  ],
};

const RootLayout = ({ children }: { readonly children: ReactNode }) => (
  <html
    className={`${inter.variable} ${geistMono.variable}`}
    lang="en"
    suppressHydrationWarning
  >
    <body className="flex min-h-screen flex-col font-sans antialiased">
      <Provider>{children}</Provider>
    </body>
  </html>
);

export default RootLayout;

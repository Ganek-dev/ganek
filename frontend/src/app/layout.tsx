import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/space-grotesk";

import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";

import "./globals.css";

import { publicBaseUrl } from "@/lib/site";

export const metadata: Metadata = {
  // absolute URLs for OG/twitter images and the sitemap's canonical origin
  metadataBase: new URL(publicBaseUrl()),
  title: "Ganek",
  description: "Open-source careers pages with built-in skill screening",
};

// <meta name="color-scheme">: the browser paints the right canvas and native
// controls before globals.css arrives (no white flash in dark mode). The
// stylesheet then pins the scheme per theme.
export const viewport: Viewport = {
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={GeistSans.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}

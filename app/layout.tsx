import type { Metadata } from "next";
import type { Viewport } from "next";
import "@fontsource-variable/instrument-sans";
import "@fontsource/instrument-serif/400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Note Everything",
  description: "Un carnet privé pour tes notes de travail et personnelles.",
  robots: { index: false, follow: false },
  other: { "page-type": "software", "site-kind": "software" },
};

export const viewport: Viewport = { themeColor: "#19191c" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className="m-enter" data-type="software">
      <body>{children}</body>
    </html>
  );
}

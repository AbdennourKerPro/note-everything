import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Note Everything",
  description: "Un carnet privé pour tes notes de travail et personnelles.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}

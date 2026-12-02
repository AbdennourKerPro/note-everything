import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Note Everything",
  description: "A private daily log for work and personal notes.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

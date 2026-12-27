import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Majara · ماجَرى — AI Curation & Opportunity Radar",
  description:
    "Personal & team AI agent curating tech reads, job alerts, and updates on your schedule.",
};

export const viewport: Viewport = {
  themeColor: "#0B132B",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased bg-majara-canvas text-majara-ink">{children}</body>
    </html>
  );
}

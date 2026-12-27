import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Majara · ماجَرى — AI Curation & Opportunity Radar",
  description:
    "Personal & team AI agent curating tech reads, job alerts, and updates on your schedule.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}

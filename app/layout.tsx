import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fast Stop Stint Planner",
  description: "Plan fuel, tyres, drivers and pit strategy for iRacing endurance races.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

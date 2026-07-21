import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stint Planner",
  description: "iRacing endurance stint & fuel planner",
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

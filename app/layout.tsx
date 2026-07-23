import type { Metadata } from "next";
import "./globals.css";
import { getLang } from "@/app/_lib/lang-server";
import { LanguageProvider } from "@/app/_components/LanguageProvider";

export const metadata: Metadata = {
  title: "Fast Stop Stint Planner",
  description: "Plan fuel, tyres, drivers and pit strategy for iRacing endurance races.",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const lang = await getLang();
  return (
    <html lang={lang}>
      <body>
        <LanguageProvider lang={lang}>{children}</LanguageProvider>
      </body>
    </html>
  );
}

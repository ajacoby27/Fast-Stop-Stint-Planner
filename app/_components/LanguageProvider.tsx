"use client";

import { createContext, useContext } from "react";
import { tr, type Lang } from "@/app/_lib/i18n";

const LangContext = createContext<Lang>("en");

export function LanguageProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

/** Client-side translator hook: `const t = useT(); t("key")`. */
export function useT() {
  const lang = useContext(LangContext);
  return (key: string) => tr(lang, key);
}

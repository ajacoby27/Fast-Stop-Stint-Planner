import { cookies } from "next/headers";
import { LANGS, type Lang } from "@/app/_lib/i18n";

/** Read the current language from the `lang` cookie (server components only). */
export async function getLang(): Promise<Lang> {
  const store = await cookies();
  const v = store.get("lang")?.value as Lang | undefined;
  return v && LANGS.includes(v) ? v : "en";
}

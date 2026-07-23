"use client";

import { LANGS, LANG_NAMES, type Lang } from "@/app/_lib/i18n";

/** Language picker: sets the `lang` cookie and reloads so server + client re-render. */
export default function LanguageSwitcher({ current }: { current: Lang }) {
  function change(next: string) {
    document.cookie = `lang=${next}; path=/; max-age=31536000`;
    window.location.reload();
  }
  return (
    <select
      value={current}
      onChange={(e) => change(e.target.value)}
      aria-label="Language"
      className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-sm text-neutral-200 focus:outline-none focus:border-emerald-500"
    >
      {LANGS.map((l) => (
        <option key={l} value={l}>
          {LANG_NAMES[l]}
        </option>
      ))}
    </select>
  );
}

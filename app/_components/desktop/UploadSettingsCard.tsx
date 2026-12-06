"use client";

import { useEffect, useState } from "react";
import { useT } from "@/app/_components/LanguageProvider";
import type { TeamRef } from "@/app/_lib/telemetry/types";
import {
  getDesktop,
  statusLine,
  type FastStopDesktop,
  type UploadSettings,
  type UploaderStatus,
} from "@/app/_lib/desktop";

/** Upload settings for this PC — rendered only inside the Fast Stop desktop app. */
export default function UploadSettingsCard({ teams }: { teams: TeamRef[] }) {
  const t = useT();
  const [desktop, setDesktop] = useState<FastStopDesktop | null>(null);
  const [settings, setSettings] = useState<UploadSettings | null>(null);
  const [status, setStatus] = useState<UploaderStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const d = getDesktop();
    if (!d) return;
    setDesktop(d);
    void d.getSettings().then(setSettings);
    void d.getStatus().then(setStatus);
    const off = d.onStatus(setStatus);
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);

  if (!desktop || !settings) return null;
  const d = desktop;

  async function update(patch: Partial<UploadSettings>) {
    setSettings(await d.setSettings(patch));
  }

  return (
    <section className="mb-6 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-400">{t("upTitle")}</h2>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="up-team" className="mb-1 block text-xs text-neutral-500">{t("upTeam")}</label>
          <select
            id="up-team"
            value={settings.teamId ?? ""}
            onChange={(e) => {
              const team = teams.find((tm) => tm.id === e.target.value);
              void update({ teamId: team?.id ?? null, teamName: team?.name ?? null });
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-3 py-2 text-neutral-100"
          >
            <option value="">{t("upChooseTeam")}</option>
            {teams.map((tm) => (
              <option key={tm.id} value={tm.id}>{tm.name}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 py-2 text-neutral-300">
          <input
            type="checkbox"
            className="accent-emerald-500"
            checked={settings.enabled}
            onChange={(e) => void update({ enabled: e.target.checked })}
          />
          {t("upEnabled")}
        </label>
        {typeof settings.shareLive === "boolean" && (
          <label className="flex items-center gap-2 py-2 text-neutral-300">
            <input
              type="checkbox"
              className="accent-emerald-500"
              checked={settings.shareLive}
              onChange={(e) => void update({ shareLive: e.target.checked })}
            />
            {t("pwShare")}
          </label>
        )}
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-xs text-neutral-500">{t("upFolder")}</div>
          <div className="flex items-center gap-2">
            <span className="truncate font-mono text-xs text-neutral-300">{settings.telemetryDir}</span>
            <button
              type="button"
              className="shrink-0 text-emerald-400 hover:underline"
              onClick={async () => {
                const p = await d.pickFolder();
                if (p) await update({ telemetryDir: p });
              }}
            >
              {t("upChange")}
            </button>
          </div>
        </div>
        <button
          type="button"
          className="rounded-lg border border-neutral-700 px-3 py-2 text-neutral-200 hover:border-emerald-600"
          onClick={() => void d.uploadPastSessions()}
        >
          {t("upPast")}
        </button>
      </div>
      {status && <p className="mt-3 text-neutral-400">{statusLine(status, t, now)}</p>}
    </section>
  );
}

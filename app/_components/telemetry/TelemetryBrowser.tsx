"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useT } from "@/app/_components/LanguageProvider";
import ConfirmButton from "@/app/_components/ConfirmButton";
import type { LapRow, SessionFilter, TeamRef } from "@/app/_lib/telemetry/types";
import {
  combos as buildCombos,
  leaderboard,
  meVsFastest,
  compareToMyBest,
  fmtLapMs,
  fmtGapMs,
  fmtSectorMs,
} from "@/app/_lib/telemetry/leaderboard";
import { compareHref, MAX_COMPARE } from "@/app/_lib/telemetry/compareUrl";
import { deleteLapAction, moveLapAction } from "@/app/teams/[teamId]/telemetry/actions";
import { segButtonClass } from "@/app/_lib/format";

const FILTERS: SessionFilter[] = ["all", "practice", "qualify", "race"];
const SESSION_KEY: Record<string, string> = {
  all: "sessAll",
  practice: "sessPractice",
  qualify: "sessQualify",
  race: "sessRace",
  other: "sessOther",
};

export default function TelemetryBrowser({
  teamId,
  rows,
  myUserId,
  otherTeams,
}: {
  teamId: string;
  rows: LapRow[];
  myUserId: string;
  otherTeams: TeamRef[];
}) {
  const t = useT();
  const combos = useMemo(() => buildCombos(rows), [rows]);
  const [comboKey, setComboKey] = useState(combos[0]?.key ?? "");
  const [filter, setFilter] = useState<SessionFilter>("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);

  const activeKey = combos.some((c) => c.key === comboKey) ? comboKey : (combos[0]?.key ?? "");

  const { entries, fastestSectors } = useMemo(
    () => leaderboard(rows, activeKey, filter, myUserId),
    [rows, activeKey, filter, myUserId],
  );
  const visibleIds = useMemo(() => new Set(entries.flatMap((e) => e.laps.map((l) => l.id))), [entries]);
  const visibleSelected = selected.filter((id) => visibleIds.has(id));
  const mvf = meVsFastest(entries);

  if (combos.length === 0) return <p className="text-neutral-500">{t("noLapsYet")}</p>;

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_COMPARE ? s : [...s, id]));
  }

  function lapCheckbox(id: string) {
    return (
      <input
        type="checkbox"
        className="accent-emerald-500"
        checked={visibleSelected.includes(id)}
        disabled={!visibleSelected.includes(id) && visibleSelected.length >= MAX_COMPARE}
        onChange={() => toggle(id)}
      />
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="combo" className="mb-1 block text-xs text-neutral-500">{t("carTrack")}</label>
          <select
            id="combo"
            value={activeKey}
            onChange={(e) => {
              setComboKey(e.target.value);
              setSelected([]);
              setExpanded(null);
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-3 py-2 text-neutral-100"
          >
            {combos.map((c) => (
              <option key={c.key} value={c.key}>
                {c.carName} · {c.trackName} ({c.lapCount})
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <button key={f} type="button" className={segButtonClass(filter === f)} onClick={() => {
                setFilter(f);
                setSelected([]);
              }}>
              {t(SESSION_KEY[f] ?? "sessOther")}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {mvf && (
            <Link href={compareHref(teamId, mvf)} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500">
              {t("meVsFastest")}
            </Link>
          )}
          {visibleSelected.length > 0 && (
            <Link href={compareHref(teamId, visibleSelected)} className="rounded-lg border border-emerald-600 px-4 py-2 text-sm font-semibold text-emerald-400 hover:bg-emerald-950/40">
              {t("compareSelected")} ({visibleSelected.length} {t("selectedMax")})
            </Link>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="text-neutral-500">{t("noLapsInFilter")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="py-2 pr-2"></th>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">{t("colDriver")}</th>
                <th className="py-2 pr-3">{t("colLapTime")}</th>
                <th className="py-2 pr-3">{t("colGap")}</th>
                <th className="py-2 pr-3">{t("colSectors")}</th>
                <th className="py-2 pr-3">{t("colSession")}</th>
                <th className="py-2 pr-3">{t("colDate")}</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <FragmentRows key={e.userId}>
                  <tr className={`border-t border-neutral-800 ${e.isMe ? "bg-emerald-950/20" : ""}`}>
                    <td className="py-2 pr-2">{lapCheckbox(e.best.id)}</td>
                    <td className="py-2 pr-3 text-neutral-500">{i + 1}</td>
                    <td className="py-2 pr-3 font-medium text-neutral-100">{e.driverName}</td>
                    <td className="py-2 pr-3 font-mono text-neutral-100">{fmtLapMs(e.best.lap_time_ms)}</td>
                    <td className="py-2 pr-3 font-mono text-neutral-400">{fmtGapMs(e.gapMs)}</td>
                    <td className="py-2 pr-3 font-mono">
                      {e.best.sectors_ms.map((s, k) => (
                        <span key={k} className={`mr-2 ${s === fastestSectors[k] ? "text-fuchsia-400" : "text-neutral-400"}`}>
                          {fmtSectorMs(s)}
                        </span>
                      ))}
                    </td>
                    <td className="py-2 pr-3 text-neutral-400">{t(SESSION_KEY[e.best.session_type] ?? "sessOther")}</td>
                    <td className="py-2 pr-3 text-neutral-500">{new Date(e.best.driven_at).toLocaleDateString()}</td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {!e.isMe && (
                        <Link href={compareHref(teamId, compareToMyBest(entries, e.best.id))} className="mr-3 text-emerald-400 hover:underline">
                          {t("compareMyBest")}
                        </Link>
                      )}
                      <button type="button" className="text-neutral-400 hover:text-neutral-100" onClick={() => setExpanded(expanded === e.userId ? null : e.userId)}>
                        {expanded === e.userId ? t("hideLaps") : `${t("showLaps")} (${e.laps.length})`}
                      </button>
                    </td>
                  </tr>
                  {expanded === e.userId &&
                    e.laps.map((l) => (
                      <tr key={l.id} className="bg-neutral-900/40 text-xs">
                        <td className="py-1 pr-2">{lapCheckbox(l.id)}</td>
                        <td className="py-1 pr-3"></td>
                        <td className="py-1 pr-3 text-neutral-500">{t("lapWord")} {l.lap_number}</td>
                        <td className="py-1 pr-3 font-mono text-neutral-200">{fmtLapMs(l.lap_time_ms)}</td>
                        <td className="py-1 pr-3"></td>
                        <td className="py-1 pr-3 font-mono text-neutral-500">{l.sectors_ms.map(fmtSectorMs).join("  ")}</td>
                        <td className="py-1 pr-3 text-neutral-500">{t(SESSION_KEY[l.session_type] ?? "sessOther")}</td>
                        <td className="py-1 pr-3 text-neutral-500">{new Date(l.driven_at).toLocaleString()}</td>
                        <td className="py-1 text-right">
                          {e.isMe && (
                            <div className="flex justify-end gap-2">
                              {otherTeams.length > 0 && (
                                <form action={moveLapAction} className="flex gap-1">
                                  <input type="hidden" name="teamId" value={teamId} />
                                  <input type="hidden" name="lapId" value={l.id} />
                                  <select name="targetTeamId" defaultValue="" className="rounded border border-neutral-700 bg-neutral-800 px-1 py-0.5">
                                    <option value="" disabled>{t("moveTo")}</option>
                                    {otherTeams.map((tm) => (
                                      <option key={tm.id} value={tm.id}>{tm.name}</option>
                                    ))}
                                  </select>
                                  <button className="text-neutral-300 hover:text-white">{t("moveLap")}</button>
                                </form>
                              )}
                              <form action={deleteLapAction}>
                                <input type="hidden" name="teamId" value={teamId} />
                                <input type="hidden" name="lapId" value={l.id} />
                                <ConfirmButton message={t("confirmDeleteLap")} className="text-red-400 hover:text-red-300">
                                  {t("deleteLap")}
                                </ConfirmButton>
                              </form>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                </FragmentRows>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

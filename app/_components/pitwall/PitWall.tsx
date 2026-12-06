"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/app/_components/LanguageProvider";
import { planFromState, type PlannerState } from "@/app/_lib/plannerState";
import { litersToGallons } from "@/src/calc/units";
import { segButtonClass } from "@/app/_lib/format";
import { checkAgainstPlan, frameStatus, isFuelFrame, upsertFrame, type FuelFrame } from "@/app/_lib/telemetry/pitwall";

type Props = { teamId: string; plans: { id: string; name: string; raceName: string; data: PlannerState }[] };

export default function PitWall({ teamId, plans }: Props) {
  const t = useT();
  const [frames, setFrames] = useState<Record<string, FuelFrame>>({});
  const [conn, setConn] = useState<string>("CONNECTING");
  const [now, setNow] = useState(() => Date.now());
  const [gal, setGal] = useState(false);
  const [planId, setPlanId] = useState("");

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session) supabase.realtime.setAuth(data.session.access_token);
      const channel = supabase
        .channel("pitwall:" + teamId, { config: { private: true } })
        .on("broadcast", { event: "fuel" }, ({ payload }) => {
          if (isFuelFrame(payload)) setFrames((m) => upsertFrame(m, payload));
        })
        .subscribe((status) => setConn(status));
      cleanup = () => void supabase.removeChannel(channel);
    })();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      cleanup?.();
    };
  }, [teamId]);

  const runs = useMemo(() => {
    const p = plans.find((x) => x.id === planId);
    if (!p) return null;
    try {
      return planFromState(p.data).runs;
    } catch {
      return null;
    }
  }, [plans, planId]);

  const lastRun = runs && runs.length > 0 ? Math.max(...runs.map((r) => r.run)) : null;
  const unit = gal ? "gal" : "L";
  const vol = (l: number | null, d = 1) => (l === null ? "—" : (gal ? litersToGallons(l) : l).toFixed(d));
  const num = (n: number | null, d = 1) => (n === null ? "—" : n.toFixed(d));
  const fill = (s: string, vars: Record<string, string | number>) =>
    Object.entries(vars).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), s);
  const signed = (n: number, d: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(d);

  const rank = { live: 0, garage: 1, stale: 2 } as const;
  const list = Object.values(frames).sort(
    (a, b) => rank[frameStatus(a, now)] - rank[frameStatus(b, now)] || b.ts - a.ts,
  );

  return (
    <div>
      {conn !== "SUBSCRIBED" && (
        <p className="mb-4 rounded bg-neutral-900 px-3 py-2 text-sm text-amber-300">
          {conn === "CHANNEL_ERROR"
            ? t("pwUnavailable")
            : conn === "TIMED_OUT" || conn === "CLOSED"
              ? t("pwReconnecting")
              : t("pwConnecting")}
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-neutral-300">
          {t("pwPlan")}
          <select
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
            className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-neutral-100"
          >
            <option value="">{t("pwNoPlan")}</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.raceName} — {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="inline-flex overflow-hidden rounded border border-neutral-700">
          {([["L", false], ["gal", true]] as const).map(([label, v]) => (
            <button key={label} type="button" onClick={() => setGal(v)} className={segButtonClass(gal === v)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {list.length === 0 ? (
        <p className="text-neutral-500">{t("pwEmpty")}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {list.map((f) => {
            const st = frameStatus(f, now);
            const age = Math.max(0, Math.round((now - f.ts) / 1000));
            const label = st === "stale" ? `${t("pwNoData")} · ${fill(t("pwAgo"), { s: age })}` : st === "garage" ? t("pwGarage") : f.onPitRoad ? t("pwPits") : t("pwLive");
            const badge = st === "live" ? (f.onPitRoad ? "bg-amber-900/60 text-amber-300" : "bg-emerald-900/60 text-emerald-300") : "bg-neutral-800 text-neutral-400";
            const check = runs ? checkAgainstPlan(f, runs) : null;
            return (
              <section key={f.userId} className={`rounded-lg border border-neutral-800 bg-neutral-900/40 p-4 ${st === "stale" ? "opacity-50" : ""}`}>
                <div className="mb-2 flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-neutral-100">{f.driverName ?? "—"}</div>
                    <div className="text-xs text-neutral-500">{[f.car, f.track].filter(Boolean).join(" · ")}</div>
                  </div>
                  <span className={`rounded px-2 py-0.5 text-xs ${badge}`}>{label}</span>
                </div>
                <div className="mb-3 text-4xl font-bold tabular-nums text-neutral-100">
                  {vol(f.fuelL)} <span className="text-base font-normal text-neutral-500">{unit}</span>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className="text-neutral-500">{t("pwAvg")}</dt>
                  <dd className="text-right text-neutral-200">{vol(f.avgPerLapL, 2)} {unit}</dd>
                  <dt className="text-neutral-500">{t("pwLapsLeft")}</dt>
                  <dd className="text-right text-neutral-200">{num(f.lapsLeft)}</dd>
                  <dt className="text-neutral-500">{t("pwRaceLeft")}</dt>
                  <dd className="text-right text-neutral-200">{num(f.lapsRemainInSession)}</dd>
                  <dt className="text-neutral-500">{t("pwNeed")}</dt>
                  <dd className="text-right text-neutral-200">{vol(f.refuelToFinishL)} {unit}</dd>
                </dl>
                {check && (
                  <div className="mt-3 space-y-1 border-t border-neutral-800 pt-3 text-sm">
                    <div className="text-neutral-300">
                      {check.run === lastRun
                        ? fill(t("pwFinishAt"), { n: check.plannedEndLap })
                        : fill(t("pwStopAfter"), { lap: check.plannedEndLap, n: check.lapsToPlannedStop })}
                    </div>
                    {check.spareLaps !== null && (
                      <div className={check.spareLaps >= 0 ? "font-medium text-emerald-400" : "font-medium text-red-400"}>
                        {check.spareLaps >= 0
                          ? fill(t("pwSpare"), { n: check.spareLaps.toFixed(1) })
                          : fill(t("pwShort"), { n: "−" + Math.abs(check.spareLaps).toFixed(1) })}
                      </div>
                    )}
                    {check.burnDeltaL !== null && (
                      <div className="text-neutral-400">
                        {fill(t("pwBurn"), {
                          d: `${signed(gal ? litersToGallons(check.burnDeltaL) : check.burnDeltaL, 2)} ${unit}`,
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

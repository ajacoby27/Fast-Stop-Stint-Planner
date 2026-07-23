"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { PlannerState } from "@/app/_lib/plannerState";
import { useT } from "@/app/_components/LanguageProvider";

interface SavedPlan {
  id: string;
  name: string;
  data: PlannerState;
  updated_at: string;
}

interface Props {
  raceId: string;
  state: PlannerState;
  onLoad: (state: PlannerState) => void;
}

export default function PlansPanel({ raceId, state, onLoad }: Props) {
  const t = useT();
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const supabase = createClient();

  const refresh = useCallback(async () => {
    const { data } = await supabase
      .from("plans")
      .select("id, name, data, updated_at")
      .eq("race_id", raceId)
      .order("updated_at", { ascending: false });
    setPlans((data as SavedPlan[] | null) ?? []);
  }, [raceId, supabase]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function save() {
    const n = name.trim();
    if (!n) {
      setStatus(t("enterPlanName"));
      return;
    }
    const existing = plans.find((p) => p.name === n);
    const { error } = existing
      ? await supabase.from("plans").update({ data: state, updated_at: new Date().toISOString() }).eq("id", existing.id)
      : await supabase.from("plans").insert({ race_id: raceId, name: n, data: state });
    if (error) {
      setStatus(error.message);
      return;
    }
    setStatus(existing ? `Updated "${n}"` : `Saved "${n}"`);
    await refresh();
  }

  async function remove(id: string) {
    const { error } = await supabase.from("plans").delete().eq("id", id);
    if (!error) await refresh();
  }

  return (
    <section className="mb-6 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t("savedPlans")}</h2>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("planNamePh")}
          className="rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500"
        />
        <button
          type="button"
          onClick={save}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
        >
          {t("save")}
        </button>
        {status && <span className="text-xs text-neutral-400">{status}</span>}
      </div>
      {plans.length > 0 && (
        <ul className="mt-3 space-y-1">
          {plans.map((p) => (
            <li key={p.id} className="flex items-center justify-between rounded border border-neutral-800 px-3 py-2 text-sm">
              <span className="text-neutral-200">{p.name}</span>
              <span className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onLoad(p.data);
                    setName(p.name);
                    setStatus(`Loaded "${p.name}"`);
                  }}
                  className="text-emerald-400 hover:underline"
                >
                  {t("load")}
                </button>
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  className="text-neutral-500 hover:text-red-400"
                  aria-label="Delete plan"
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

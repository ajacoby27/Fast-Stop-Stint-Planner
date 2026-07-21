"use client";

import { useMemo, useState } from "react";
import { defaultFormState, buildPlanInput, convertFormFuelUnits, type FormState, type Units } from "@/app/_lib/form";
import { segButtonClass } from "@/app/_lib/format";
import { planStints } from "@/src/calc/engine";
import PlannerForm from "@/app/_components/PlannerForm";
import ResultsPanel from "@/app/_components/ResultsPanel";

export default function Home() {
  const [form, setForm] = useState<FormState>(defaultFormState);
  const [units, setUnits] = useState<Units>("liters");

  const plan = useMemo(() => planStints(buildPlanInput(form, units)), [form, units]);

  const onChange = (patch: Partial<FormState>) =>
    setForm((prev) => ({ ...prev, ...patch }));

  const onUnitsChange = (next: Units) => {
    setForm((prev) => convertFormFuelUnits(prev, units, next));
    setUnits(next);
  };

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-emerald-400">
          STINT PLANNER
        </h1>
        <div className="inline-flex overflow-hidden rounded border border-neutral-700">
          {(["liters", "gallons"] as const).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => onUnitsChange(u)}
              className={segButtonClass(units === u)}
            >
              {u === "liters" ? "L" : "gal"}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">
            Inputs
          </h2>
          <PlannerForm form={form} units={units} onChange={onChange} />
        </section>
        <section className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">
            Results
          </h2>
          <ResultsPanel plan={plan} units={units} />
        </section>
      </div>
    </main>
  );
}

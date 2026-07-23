"use client";

import type { Driver } from "@/app/_lib/drivers";
import { newDriver } from "@/app/_lib/drivers";
import { useT } from "@/app/_components/LanguageProvider";

interface Props {
  drivers: Driver[];
  onChange: (drivers: Driver[]) => void;
}

export default function DriversRoster({ drivers, onChange }: Props) {
  const t = useT();
  const update = (id: string, patch: Partial<Driver>) =>
    onChange(drivers.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const add = () => onChange([...drivers, newDriver(drivers.length)]);
  const remove = (id: string) => onChange(drivers.filter((d) => d.id !== id));

  return (
    <div className="space-y-2">
      <div className="text-xs uppercase tracking-wide text-neutral-400">{t("drivers")}</div>
      {drivers.map((d) => (
        <div key={d.id} className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Driver colour"
            value={d.color}
            onChange={(e) => update(d.id, { color: e.target.value })}
            className="h-7 w-8 rounded border border-neutral-700 bg-neutral-800"
          />
          <input
            className="flex-1 rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500"
            placeholder={t("namePh")}
            value={d.name}
            onChange={(e) => update(d.id, { name: e.target.value })}
          />
          <input
            className="w-20 rounded bg-neutral-800 border border-neutral-700 px-2 py-1 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500"
            placeholder={t("fuelLapPh")}
            inputMode="decimal"
            aria-label="Driver fuel per lap target"
            value={d.fuelTarget}
            onChange={(e) => update(d.id, { fuelTarget: e.target.value })}
          />
          <button
            type="button"
            onClick={() => remove(d.id)}
            className="rounded px-2 py-1 text-sm text-neutral-400 hover:text-red-400"
            aria-label="Remove driver"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="rounded bg-neutral-800 px-3 py-1 text-sm text-emerald-400 hover:bg-neutral-700"
      >
        {t("addDriver")}
      </button>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useT } from "@/app/_components/LanguageProvider";
import { fmtM } from "@/app/_lib/telemetry/segment-metrics";
import { SEGMENT_NAME_MAX, type Segment } from "@/app/_lib/telemetry/segments";

export default function SegmentList({
  segments,
  isManager,
  onSelect,
  onRename,
  onDelete,
}: {
  segments: Segment[];
  isManager: boolean;
  onSelect: (s: Segment) => void;
  onRename: (s: Segment, name: string) => Promise<boolean>;
  onDelete: (s: Segment) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  if (segments.length === 0) return <p className="text-xs text-neutral-500">{t("segNone")}</p>;

  return (
    <ul className="space-y-1 text-sm">
      {segments.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-2">
          {editing === s.id ? (
            <form
              className="flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                void onRename(s, draft).then((ok) => {
                  if (ok) setEditing(null);
                });
              }}
            >
              <input
                autoFocus
                value={draft}
                maxLength={SEGMENT_NAME_MAX}
                onChange={(e) => setDraft(e.target.value)}
                className="rounded border border-neutral-700 bg-neutral-800 px-2 py-0.5 text-neutral-100"
              />
              <button className="text-emerald-400 hover:underline">{t("segSave")}</button>
              <button type="button" className="text-neutral-400 hover:text-neutral-200" onClick={() => setEditing(null)}>
                {t("segCancel")}
              </button>
            </form>
          ) : (
            <button type="button" onClick={() => onSelect(s)} className="text-left hover:text-emerald-400">
              <span className="font-medium text-neutral-100">{s.name}</span>{" "}
              <span className="text-xs text-neutral-500">
                {fmtM(s.start_m)}–{fmtM(s.end_m)}
              </span>
            </button>
          )}
          {isManager && editing !== s.id && (
            <span className="ml-auto flex gap-2 text-xs">
              <button
                type="button"
                className="text-neutral-400 hover:text-neutral-200"
                onClick={() => {
                  setEditing(s.id);
                  setDraft(s.name);
                }}
              >
                {t("segRename")}
              </button>
              <button
                type="button"
                className="text-red-400 hover:text-red-300"
                onClick={() => {
                  if (window.confirm(t("segConfirmDelete"))) onDelete(s);
                }}
              >
                {t("segDelete")}
              </button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

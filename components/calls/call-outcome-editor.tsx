"use client";

import { useState } from "react";
import { api, type CallRecord } from "@/components/api";
import { outcomeLabel } from "@/lib/outcome";

const OPTIONS = [
  { value: "", label: "Not set" },
  { value: "confirmed", label: "Confirmed" },
  { value: "on_hold", label: "On hold" },
  { value: "cancelled", label: "Cancelled" },
];

export function CallOutcomeEditor({ call, onSaved }: { call: CallRecord; onSaved: (call: CallRecord) => void }) {
  const [value, setValue] = useState(call.outcome ?? "");
  const [note, setNote] = useState(call.outcomeNote ?? "");
  const [saving, setSaving] = useState(false);

  if (!call.endedAt) return <span>—</span>;

  return (
    <div className="stack" style={{ minWidth: 180 }}>
      <select
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`Outcome for call ${call.id}`}
      >
        {OPTIONS.map((opt) => (
          <option key={opt.value || "none"} value={opt.value}>{opt.label}</option>
        ))}
      </select>
      <input
        type="text"
        value={note}
        placeholder="Outcome note"
        onChange={(e) => setNote(e.target.value)}
        aria-label="Outcome note"
      />
      <button
        type="button"
        disabled={saving}
        onClick={() => {
          setSaving(true);
          void api<{ call: CallRecord }>(`/api/calls/${call.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              outcome: value || null,
              outcomeNote: note,
            }),
          })
            .then((result) => onSaved(result.call))
            .finally(() => setSaving(false));
        }}
      >
        {saving ? "Saving…" : "Save outcome"}
      </button>
      <span className="hint">{outcomeLabel(call.outcome)}</span>
    </div>
  );
}

export function RecordingActions({ call }: { call: CallRecord }) {
  if (!call.hasRecording) return null;
  return (
    <div className="row table-actions">
      <a href={`/api/calls/${call.id}/recording`} target="_blank" rel="noreferrer">
        Play
      </a>
      <a href={`/api/calls/${call.id}/recording?download=1`}>Download</a>
    </div>
  );
}
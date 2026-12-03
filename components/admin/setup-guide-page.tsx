"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Channel } from "../api";
import { AdminPageHeader } from "./admin-page-header";
import {
  ANDROID_REQUIREMENTS,
  ANDROID_STEPS,
  ANDROID_TROUBLESHOOTING,
  GATEWAY_REQUIREMENTS,
  GATEWAY_STEPS,
  GATEWAY_TROUBLESHOOTING,
  type GuideStep,
  type SetupTab,
} from "@/lib/setup-guide-content";

type GatewayStatus = {
  trunkMode: string;
  host: string;
  infinix?: { ready: boolean; host: string; port: string; username: string };
  passwordSet?: boolean;
};

const CHECKLIST_KEY = "agent-line-setup-guide-checks-v1";

function loadChecks(tab: SetupTab): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const all = JSON.parse(localStorage.getItem(CHECKLIST_KEY) ?? "{}") as Record<string, Record<string, boolean>>;
    return all[tab] ?? {};
  } catch {
    return {};
  }
}

function saveChecks(tab: SetupTab, checks: Record<string, boolean>) {
  try {
    const all = JSON.parse(localStorage.getItem(CHECKLIST_KEY) ?? "{}") as Record<string, Record<string, boolean>>;
    all[tab] = checks;
    localStorage.setItem(CHECKLIST_KEY, JSON.stringify(all));
  } catch {
    /* ignore quota */
  }
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="setup-copy"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      {copied ? "Copied" : `Copy ${label}`}
    </button>
  );
}

function StepCard({
  step,
  index,
  checked,
  onToggle,
}: {
  step: GuideStep;
  index: number;
  checked: boolean;
  onToggle: () => void;
}) {
  const [open, setOpen] = useState(!checked);
  return (
    <article className={`panel setup-step ${checked ? "is-done" : ""}`}>
      <div className="setup-step-head">
        <label className="setup-check">
          <input type="checkbox" checked={checked} onChange={onToggle} />
          <span className="setup-step-num">{index + 1}</span>
        </label>
        <button type="button" className="setup-step-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <strong>{step.title}</strong>
          <span className="hint">{step.summary}</span>
        </button>
      </div>
      {open ? (
        <div className="setup-step-body stack">
          <div>
            <p className="setup-label">What to do</p>
            <p>{step.do}</p>
          </div>
          {step.values.length > 0 ? (
            <div>
              <p className="setup-label">Exact values</p>
              <ul className="setup-values">
                {step.values.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div>
            <p className="setup-label">Success looks like</p>
            <p>{step.success}</p>
          </div>
          {step.copies?.map((block) => (
            <div key={block.label} className="setup-code-block">
              <p className="setup-label">{block.label}</p>
              <pre>{block.text}</pre>
              <CopyButton text={block.text} label={block.label} />
            </div>
          ))}
          <p className="hint setup-source">Source: {step.source}</p>
        </div>
      ) : null}
    </article>
  );
}

export function SetupGuidePage() {
  const [tab, setTab] = useState<SetupTab>("android");
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [ami, setAmi] = useState<"up" | "down" | "unknown">("unknown");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [checks, setChecks] = useState<Record<string, boolean>>({});

  const steps = tab === "android" ? ANDROID_STEPS : GATEWAY_STEPS;
  const requirements = tab === "android" ? ANDROID_REQUIREMENTS : GATEWAY_REQUIREMENTS;
  const troubleshooting = tab === "android" ? ANDROID_TROUBLESHOOTING : GATEWAY_TROUBLESHOOTING;

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [gatewayData, board] = await Promise.all([
        api<GatewayStatus>("/api/admin/gateway"),
        api<{ channels: Channel[]; ami: "up" | "down" }>("/api/channels"),
      ]);
      setGateway(gatewayData);
      setChannels(board.channels);
      setAmi(board.ami);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const id = window.setInterval(() => void loadStatus(), 30_000);
    return () => window.clearInterval(id);
  }, [loadStatus]);

  useEffect(() => {
    setChecks(loadChecks(tab));
  }, [tab]);

  const configuredLines = channels.filter((c) => c.e164).length;
  const freeLines = channels.filter((c) => c.e164 && c.state === "idle").length;

  const connectionHeadline = useMemo(() => {
    if (loading) return "Checking connection…";
    const mode = gateway?.trunkMode ?? "—";
    if (mode === "infinix") {
      return gateway?.infinix?.ready ? "Infinix trunk configured on server" : "Infinix password not set on server";
    }
    if (mode === "gateway") {
      return gateway?.host ? `GSM gateway target ${gateway.host}` : "Gateway host not saved";
    }
    return `Trunk mode: ${mode}`;
  }, [gateway, loading]);

  function toggleCheck(id: string) {
    setChecks((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveChecks(tab, next);
      return next;
    });
  }

  const doneCount = steps.filter((s) => checks[s.id]).length;

  return (
    <div className="admin-page stack setup-guide-page">
      <AdminPageHeader
        title="Setup guide"
        description="Step-by-step connection for your shop phone line or GSM gateway. Progress is saved in this browser only."
      />

      <section className="panel setup-status" aria-live="polite">
        <div className="setup-status-grid">
          <SetupStatusItem label="Portal trunk" value={connectionHeadline} />
          <SetupStatusItem
            label="Asterisk (AMI)"
            value={ami === "up" ? "Connected" : ami === "down" ? "Offline" : "Unknown"}
            bad={ami === "down"}
          />
          <SetupStatusItem label="SIM lines configured" value={`${configuredLines} of 10`} />
          <SetupStatusItem label="Lines free now" value={String(freeLines)} />
        </div>
        <p className="hint">
          Quick links:{" "}
          <Link href="/admin/connection">Connection</Link>
          {" · "}
          <Link href="/admin/sim-lines">SIM lines</Link>
          {" · "}
          <Link href="/admin/agents">Agents</Link>
        </p>
      </section>

      {tab === "android" ? (
        <p className="panel setup-callout" role="note">
          <strong>Your phone app:</strong> This project&apos;s relay script provisions <em>Voice SIP Agent</em>. You chose a
          different handset — use the same SIP user <code>infinix</code>, password from server env, and confirm outbound
          headers <code>X-VSA-Dial</code> / <code>X-VSA-SIMSLOT</code> with your app vendor before going live.
        </p>
      ) : null}

      <div className="setup-tabs" role="tablist" aria-label="Setup path">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "android"}
          className={tab === "android" ? "is-active" : ""}
          onClick={() => setTab("android")}
        >
          Android phone
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "gateway"}
          className={tab === "gateway" ? "is-active" : ""}
          onClick={() => setTab("gateway")}
        >
          GSM gateway
        </button>
      </div>

      <p className="hint setup-progress" aria-live="polite">
        Checklist: {doneCount} of {steps.length} steps marked done on this device.
      </p>

      <section className="stack">
        <h2 className="display setup-section-title">Requirements</h2>
        <ul className="setup-req">
          {requirements.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="stack">
        <h2 className="display setup-section-title">Steps</h2>
        {steps.map((step, index) => (
          <StepCard
            key={step.id}
            step={step}
            index={index}
            checked={Boolean(checks[step.id])}
            onToggle={() => toggleCheck(step.id)}
          />
        ))}
      </section>

      <section className="stack">
        <h2 className="display setup-section-title">Troubleshooting</h2>
        <div className="panel table-wrap">
          <table className="admin-table setup-trouble">
            <thead>
              <tr>
                <th>Symptom</th>
                <th>Likely cause</th>
                <th>What to try</th>
              </tr>
            </thead>
            <tbody>
              {troubleshooting.map((row) => (
                <tr key={row.symptom}>
                  <td>{row.symptom}</td>
                  <td>{row.likely}</td>
                  <td>{row.fix}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function SetupStatusItem({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className={`setup-status-item ${bad ? "is-bad" : ""}`}>
      <p className="hint">{label}</p>
      <strong>{value}</strong>
    </div>
  );
}
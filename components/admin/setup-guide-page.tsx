"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Channel } from "../api";
import {
  allSteps,
  getSetupTrack,
  stepStorageKey,
  type GuideStep,
  type SetupTab,
} from "@/lib/setup-guide-content";

type GatewayStatus = {
  trunkMode: string;
  host: string;
  passwordSet?: boolean;
  infinix?: { ready: boolean };
};

function loadChecks(tab: SetupTab): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(stepStorageKey(tab)) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveChecks(tab: SetupTab, checks: Record<string, boolean>) {
  try {
    localStorage.setItem(stepStorageKey(tab), JSON.stringify(checks));
  } catch {
    /* ignore */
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
  expanded,
  onToggleCheck,
}: {
  step: GuideStep;
  index: number;
  checked: boolean;
  expanded: boolean;
  onToggleCheck: () => void;
}) {
  return (
    <article className={`panel setup-step ${checked ? "is-done" : ""}`}>
      <div className="setup-step-head">
        <label className="setup-check">
          <input type="checkbox" checked={checked} onChange={onToggleCheck} aria-label={`Mark step ${index + 1} done`} />
          <span className="setup-step-num">{index + 1}</span>
        </label>
        <div className="setup-step-toggle" aria-expanded={expanded}>
          <strong>{step.title}</strong>
          <span className="hint">{step.summary}</span>
        </div>
      </div>
      {expanded ? (
        <div className="setup-step-body stack">
          <p>{step.do}</p>
          {step.values.length > 0 ? (
            <ul className="setup-values">
              {step.values.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          <p className="setup-success">
            <span className="setup-label">You are done when</span>
            {step.success}
          </p>
          {step.copies?.map((block) => (
            <div key={block.label} className="setup-code-block">
              <p className="setup-label">{block.label}</p>
              <pre>{block.text}</pre>
              <CopyButton text={block.text} label={block.label} />
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function FaqList({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <header className="stack setup-faq">
      <h2 className="display setup-section-title">Common problems</h2>
      {items.map((item) => (
        <details key={item.question} className="panel setup-faq-item">
          <summary>{item.question}</summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </header>
  );
}

export function SetupGuidePage() {
  const [tab, setTab] = useState<SetupTab>("android");
  const track = useMemo(() => getSetupTrack(tab), [tab]);
  const ordered = useMemo(() => allSteps(track), [track]);

  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [ami, setAmi] = useState<"up" | "down" | "unknown">("unknown");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [techOpen, setTechOpen] = useState(true);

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
  const primaryConfigured = channels.some((c) => c.isPrimary && c.e164);

  const firstOpenId = useMemo(() => {
    const next = ordered.find((s) => !checks[s.id]);
    return next?.id ?? ordered[ordered.length - 1]?.id;
  }, [ordered, checks]);

  useEffect(() => {
    const unfinished = ordered.find((s) => !checks[s.id]);
    if (unfinished?.section === "tech") setTechOpen(true);
  }, [tab, ordered, checks]);

  const doneCount = ordered.filter((s) => checks[s.id]).length;
  const progress = ordered.length ? Math.round((doneCount / ordered.length) * 100) : 0;

  const statusLine = useMemo(() => {
    if (loading) return { label: "Checking…", next: "" };
    if (tab === "android") {
      const phoneReady = gateway?.infinix?.ready;
      const trunkOk = gateway?.trunkMode === "infinix";
      if (!phoneReady) {
        return { label: "Phone line not ready on server", next: "Ask your technician to set the server password first." };
      }
      if (ami === "down") {
        return { label: "Phone system offline", next: "Ask your technician to check the server." };
      }
      if (!trunkOk) {
        return { label: "Portal not set to Android phone", next: "Open Connection, choose Infinix phone, and save." };
      }
      if (configuredLines === 0) {
        return { label: "No SIM numbers saved yet", next: "Open SIM lines and enter your mobile numbers." };
      }
      return { label: "Ready for shop steps", next: "Keep the laptop link window open while you test." };
    }
    const hostOk = Boolean(gateway?.host);
    const passOk = gateway?.passwordSet;
    if (!hostOk || !passOk) {
      return { label: "Gateway details missing", next: "Open Connection and save the box address and login." };
    }
    if (ami === "down") {
      return { label: "Phone system offline", next: "Ask your technician to check the server." };
    }
    if (gateway?.trunkMode !== "gateway") {
      return { label: "Portal not set to GSM gateway", next: "Open Connection, choose GSM gateway, and save." };
    }
    if (!primaryConfigured) {
      return { label: "No primary line chosen", next: "Open SIM lines, enter numbers, and mark one Primary." };
    }
    return { label: "Ready for shop steps", next: "Place a test call from an agent desk." };
  }, [loading, tab, gateway, ami, configuredLines, primaryConfigured]);

  function toggleCheck(id: string) {
    setChecks((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveChecks(tab, next);
      return next;
    });
  }

  function renderSteps(steps: GuideStep[], offset: number) {
    return steps.map((step, i) => (
      <StepCard
        key={step.id}
        step={step}
        index={offset + i}
        checked={Boolean(checks[step.id])}
        expanded={step.id === firstOpenId}
        onToggleCheck={() => toggleCheck(step.id)}
      />
    ));
  }

  return (
    <div className="admin-page stack setup-guide-page">
      <header className="setup-guide-header">
        <h1 className="display">{track.pageTitle}</h1>
        <p>{track.pageDescription}</p>
      </header>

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

      <section className="panel setup-status" aria-live="polite">
        <p className="setup-status-main">
          <strong>{statusLine.label}</strong>
          {statusLine.next ? <span className="hint"> {statusLine.next}</span> : null}
        </p>
        <p className="hint setup-quick-links">
          <Link href="/admin/connection">Connection</Link>
          {" · "}
          <Link href="/admin/sim-lines">SIM lines</Link>
          {" · "}
          <Link href="/admin/agents">Agents</Link>
        </p>
      </section>

      <div className="setup-progress-wrap">
        <div className="setup-progress-label">
          <span>Progress on this device</span>
          <span>{doneCount} of {ordered.length} steps</span>
        </div>
        <div className="setup-progress-track" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="setup-progress-fill" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <p className="setup-before-start">{track.beforeYouStart}</p>

      <section className="stack">
        <h2 className="display setup-section-title">What you need in the shop</h2>
        <ul className="setup-req">
          {track.shopRequirements.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <details
        className="panel setup-tech-block"
        open={techOpen}
        onToggle={(event) => setTechOpen((event.currentTarget as HTMLDetailsElement).open)}
      >
        <summary className="setup-tech-summary">
          <strong>Technician setup</strong>
          <span className="hint">Do this first. Server, link, and firewall.</span>
        </summary>
        <div className="stack setup-tech-inner">
          <ul className="setup-req">
            {track.techRequirements.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {renderSteps(track.techSteps, 0)}
        </div>
      </details>

      <section className="stack">
        <h2 className="display setup-section-title">Shop setup</h2>
        {renderSteps(track.shopSteps, track.techSteps.length)}
      </section>

      <FaqList items={track.faq} />
    </div>
  );
}
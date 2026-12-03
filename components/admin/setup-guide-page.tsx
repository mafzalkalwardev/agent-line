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
      onClick={(event) => {
        event.stopPropagation();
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
  open,
  onOpen,
  onToggleCheck,
}: {
  step: GuideStep;
  index: number;
  checked: boolean;
  open: boolean;
  onOpen: () => void;
  onToggleCheck: () => void;
}) {
  return (
    <article className={`panel setup-step ${checked ? "is-done" : ""} ${open ? "is-open" : ""}`}>
      <div className="setup-step-head">
        <label
          className="setup-check"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => {
              event.stopPropagation();
              onToggleCheck();
            }}
            aria-label={`Mark step ${index + 1} done`}
          />
        </label>
        <button type="button" className="setup-step-toggle" onClick={onOpen} aria-expanded={open}>
          <span className="setup-step-num" aria-hidden>
            {index + 1}
          </span>
          <span className="setup-step-text">
            <strong>{step.title}</strong>
            <span className="hint">{step.summary}</span>
          </span>
        </button>
      </div>
      {open ? (
        <div className="setup-step-body stack">
          <p>{step.do}</p>
          {step.links?.length ? (
            <ul className="setup-links">
              {step.links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} target="_blank" rel="noopener noreferrer">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {step.values.length > 0 ? (
            <ul className="setup-values">
              {step.values.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          <DoneWhen text={step.success} />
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

function DoneWhen({ text }: { text: string }) {
  return (
    <div className="setup-success">
      <span className="setup-label setup-label-block">You are done when</span>
      <span className="setup-success-text">{text}</span>
    </div>
  );
}

function FaqList({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <section className="stack setup-faq">
      <h2 className="display setup-section-title">Common problems</h2>
      {items.map((item) => (
        <details key={item.question} className="panel setup-faq-item">
          <summary>{item.question}</summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </section>
  );
}

function sectionDone(steps: GuideStep[], checks: Record<string, boolean>) {
  const done = steps.filter((s) => checks[s.id]).length;
  return { done, total: steps.length };
}

function defaultOpenId(steps: GuideStep[], checks: Record<string, boolean>): string | undefined {
  return steps.find((s) => !checks[s.id])?.id ?? steps[steps.length - 1]?.id;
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
  const [openTechId, setOpenTechId] = useState<string | null>(null);
  const [openShopId, setOpenShopId] = useState<string | null>(null);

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
    setOpenTechId(null);
    setOpenShopId(null);
  }, [tab]);

  const configuredLines = channels.filter((c) => c.e164).length;
  const primaryConfigured = channels.some((c) => c.isPrimary && c.e164);

  const techProgress = useMemo(() => sectionDone(track.techSteps, checks), [track.techSteps, checks]);
  const shopProgress = useMemo(() => sectionDone(track.shopSteps, checks), [track.shopSteps, checks]);

  const techOpenId = openTechId ?? defaultOpenId(track.techSteps, checks);
  const shopOpenId = openShopId ?? defaultOpenId(track.shopSteps, checks);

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

  function renderSteps(
    steps: GuideStep[],
    offset: number,
    openId: string | undefined,
    onOpen: (id: string) => void,
  ) {
    return steps.map((step, i) => (
      <StepCard
        key={step.id}
        step={step}
        index={offset + i}
        checked={Boolean(checks[step.id])}
        open={step.id === openId}
        onOpen={() => onOpen(step.id)}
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
        <p className="setup-status-label">{statusLine.label}</p>
        {statusLine.next ? <p className="setup-status-next">{statusLine.next}</p> : null}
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
          <span>Overall progress on this device</span>
          <span>
            {doneCount} of {ordered.length} steps
          </span>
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

      <details className="panel setup-tech-block">
        <summary className="setup-tech-summary">
          <span className="setup-tech-summary-row">
            <strong>Technician setup</strong>
            <span className="setup-section-progress">
              {techProgress.done} of {techProgress.total} done
            </span>
          </span>
          <span className="hint">Do this first. Server, link, and firewall.</span>
        </summary>
        <div className="stack setup-tech-inner">
          <ul className="setup-req">
            {track.techRequirements.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {renderSteps(track.techSteps, 0, techOpenId, setOpenTechId)}
        </div>
      </details>

      <section className="stack">
        <div className="setup-section-head">
          <h2 className="display setup-section-title">Shop setup</h2>
          <span className="setup-section-progress">
            {shopProgress.done} of {shopProgress.total} done
          </span>
        </div>
        {renderSteps(track.shopSteps, track.techSteps.length, shopOpenId, setOpenShopId)}
      </section>

      <FaqList items={track.faq} />
    </div>
  );
}
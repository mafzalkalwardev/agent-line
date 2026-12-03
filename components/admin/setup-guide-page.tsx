"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { api, type Channel } from "../api";
import {
  ANDROID_TECH_REQUIREMENTS,
  GATEWAY_TECH_REQUIREMENTS,
  getAndroidTechSteps,
  getGatewayTechSteps,
  OWNER_FAQ,
  OWNER_ONE_PHONE_LIMIT,
  OWNER_WIZARD_STEPS,
  ownerConfirmStorageKey,
  ownerStepStorageKey,
  REBOOT_HELP,
  TECH_ONE_PHONE_NOTE,
  techStepStorageKey,
  type GuideStep,
  type OwnerWizardStep,
} from "@/lib/setup-guide-content";
import { PageHeader } from "../ui/page-header";

type GatewayStatus = {
  trunkMode: string;
  host: string;
  passwordSet?: boolean;
  infinix?: { ready: boolean };
};

type DownloadMeta = {
  id: string;
  version: string;
  sizeBytes: number | null;
  ready: boolean;
};

type AgentUser = { id: string; username: string; simSlot: number | null };

const OWNER_STEP_COUNT = OWNER_WIZARD_STEPS.length;

function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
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

function DownloadButtons({
  downloads,
  downloadIndex,
}: {
  downloads: OwnerWizardStep["downloads"];
  downloadIndex: Map<string, DownloadMeta>;
}) {
  if (!downloads?.length) return null;
  return (
    <ul className="setup-downloads">
      {downloads.map((item) => {
        const meta = downloadIndex.get(item.fileId);
        const disabled = meta && !meta.ready;
        return (
          <li key={item.fileId}>
            <a
              className={`setup-download-btn ${disabled ? "is-disabled" : ""}`}
              href={disabled ? undefined : `/api/admin/setup-downloads/${item.fileId}`}
              aria-disabled={disabled || undefined}
              onClick={(event) => {
                if (disabled) event.preventDefault();
              }}
            >
              Download {item.label}
              {meta ? (
                <span className="hint setup-download-meta">
                  v{meta.version} · {formatFileSize(meta.sizeBytes)}
                </span>
              ) : null}
            </a>
            {disabled ? (
              <span className="hint setup-download-missing">
                Not on server yet — ask installer to refresh shop downloads.
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function TechStepCard({
  step,
  index,
  checked,
  open,
  onOpen,
  onToggleCheck,
  downloadIndex,
}: {
  step: GuideStep;
  index: number;
  checked: boolean;
  open: boolean;
  onOpen: () => void;
  onToggleCheck: () => void;
  downloadIndex: Map<string, DownloadMeta>;
}) {
  return (
    <article className={`panel setup-step ${checked ? "is-done" : ""} ${open ? "is-open" : ""}`}>
      <div className="setup-step-head">
        <label className="setup-check" onClick={(event) => event.stopPropagation()}>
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
          {step.requirements?.length ? (
            <div className="stack setup-req-block">
              <p className="setup-label">Before you download</p>
              <ul className="setup-req">
                {step.requirements.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {step.downloads?.length ? (
            <ul className="setup-downloads">
              {step.downloads.map((item) => {
                const meta = downloadIndex.get(item.fileId);
                const disabled = meta && !meta.ready;
                return (
                  <li key={item.fileId}>
                    <a
                      className={`setup-download-btn ${disabled ? "is-disabled" : ""}`}
                      href={disabled ? undefined : `/api/admin/setup-downloads/${item.fileId}`}
                      aria-disabled={disabled || undefined}
                      onClick={(event) => {
                        if (disabled) event.preventDefault();
                      }}
                    >
                      Download {item.label}
                      {meta ? (
                        <span className="hint setup-download-meta">
                          v{meta.version} · {formatFileSize(meta.sizeBytes)}
                        </span>
                      ) : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {step.values.length > 0 ? (
            <ul className="setup-values">
              {step.values.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          <div className="setup-success">
            <span className="setup-label setup-label-block">You are done when</span>
            <span className="setup-success-text">{step.success}</span>
          </div>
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

function OwnerAutoChecks({
  stepId,
  loading,
  gateway,
  ami,
  configuredLines,
  agentCount,
  downloadIndex,
  trunkOk,
}: {
  stepId: string;
  loading: boolean;
  gateway: GatewayStatus | null;
  ami: "up" | "down" | "unknown";
  configuredLines: number;
  agentCount: number;
  downloadIndex: Map<string, DownloadMeta>;
  trunkOk: boolean;
}) {
  const lines: string[] = [];
  if (loading) {
    lines.push("Checking what the portal can see…");
  } else if (stepId === "owner-install-apps") {
    const needed = ["shizuku-apk", "voice-sip-agent-apk"];
    const ready = needed.every((id) => downloadIndex.get(id)?.ready);
    if (ready) lines.push("We can serve both install files from this portal.");
    else lines.push("Some install files are missing on the server — ask your installer.");
  } else if (stepId === "owner-portal") {
    if (gateway?.infinix?.ready) lines.push("We see the phone account configured on the server.");
    if (trunkOk) lines.push("We see Connection set to use the shop phone.");
    if (configuredLines > 0) lines.push(`We see ${configuredLines} SIM number${configuredLines === 1 ? "" : "s"} saved.`);
    if (agentCount > 0) lines.push(`We see ${agentCount} agent${agentCount === 1 ? "" : "s"} on file.`);
    if (lines.length === 0) lines.push("We cannot verify portal setup yet — use the pages linked below.");
  } else if (stepId === "owner-test-call") {
    if (ami === "up") lines.push("Phone system online right now on the server.");
    else if (ami === "down") lines.push("Phone system offline on the server — ask your installer.");
    else lines.push("We could not reach live phone status.");
  }
  if (lines.length === 0) return null;
  return (
    <StackBlock>
      <p className="setup-label">From the portal</p>
      <ul className="setup-values">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </StackBlock>
  );
}

function RebootHelp() {
  return (
    <aside className="panel setup-reboot-help stack">
      <p className="setup-label">{REBOOT_HELP.title}</p>
      <p>{REBOOT_HELP.phone}</p>
      {REBOOT_HELP.phoneList?.length ? (
        <ul className="setup-req">
          {REBOOT_HELP.phoneList.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      <p>{REBOOT_HELP.laptop}</p>
    </aside>
  );
}

function BatteryByBrand({ brands }: { brands: NonNullable<(typeof OWNER_WIZARD_STEPS)[0]["batteryBrands"]> }) {
  return (
    <details className="setup-brand-battery">
      <summary>Keep apps running (pick your phone brand)</summary>
      <div className="stack">
        {brands.map((brand) => (
          <StackBlock key={brand.id}>
            <p className="setup-label">{brand.name}</p>
            <ul className="setup-req">
              {brand.steps.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </StackBlock>
        ))}
      </div>
    </details>
  );
}

function StackBlock({ children }: { children: ReactNode }) {
  return <div className="stack">{children}</div>;
}

function OwnerWizardView({
  stepIndex,
  setStepIndex,
  confirms,
  setConfirm,
  downloadIndex,
  gateway,
  ami,
  loading,
  configuredLines,
  agentCount,
  installerBlocked,
}: {
  stepIndex: number;
  setStepIndex: (n: number) => void;
  confirms: Record<string, boolean | null>;
  setConfirm: (id: string, value: boolean) => void;
  downloadIndex: Map<string, DownloadMeta>;
  gateway: GatewayStatus | null;
  ami: "up" | "down" | "unknown";
  loading: boolean;
  configuredLines: number;
  agentCount: number;
  installerBlocked: boolean;
}) {
  const step = OWNER_WIZARD_STEPS[stepIndex];
  const trunkOk = gateway?.trunkMode === "infinix";
  const [showFixes, setShowFixes] = useState(false);

  useEffect(() => {
    setShowFixes(false);
  }, [step.id]);

  return (
  <>
      <PageHeader
        title="Connect your phone"
        description="Seven short steps for the shop owner. Your installer finishes server setup once on the technician page."
        actions={
          <Link className="btn btn-secondary" href="/admin/setup-guide?view=technician">
            Technician setup
          </Link>
        }
      />

      {installerBlocked ? (
        <section className="panel setup-installer-banner" role="alert">
          <strong>Ask your installer to finish setup first.</strong>
        </section>
      ) : null}

      <p className="hint setup-one-phone-note">{OWNER_ONE_PHONE_LIMIT}</p>

      <p className="setup-wizard-progress">
        Step {stepIndex + 1} of {OWNER_STEP_COUNT}
      </p>

      <article className="panel setup-wizard-step stack">
        <h2 className="display setup-section-title">{step.title}</h2>
        <ol className="setup-wizard-actions">
          {step.actions.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>

        {step.installerNote ? <p className="hint setup-installer-note">{step.installerNote}</p> : null}

        {step.batteryBrands?.length ? <BatteryByBrand brands={step.batteryBrands} /> : null}

        {step.downloads?.length ? (
          <DownloadButtons downloads={step.downloads} downloadIndex={downloadIndex} />
        ) : null}

        {step.portalLinks?.length ? (
          <p className="setup-portal-links">
            {step.portalLinks.map((link, i) => (
              <span key={link.href}>
                {i > 0 ? " · " : null}
                <Link href={link.href}>{link.label}</Link>
              </span>
            ))}
          </p>
        ) : null}

        <OwnerAutoChecks
          stepId={step.id}
          loading={loading}
          gateway={gateway}
          ami={ami}
          configuredLines={configuredLines}
          agentCount={agentCount}
          downloadIndex={downloadIndex}
          trunkOk={trunkOk}
        />

        <div className="setup-picture-frame" aria-hidden>
          <span className="hint">{step.pictureLabel}</span>
        </div>

        <details className="setup-screenshot-details">
          <summary>Photos to take for your records</summary>
          <ul className="setup-req">
            {step.screenshotHints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        </details>

        <div className="setup-success">
          <span className="setup-label setup-label-block">It worked if…</span>
          <span className="setup-success-text">{step.workedIf}</span>
        </div>

        {step.confirmQuestions?.map((q) => (
          <StackBlock key={q.id}>
            <p className="setup-confirm-question">{q.text}</p>
            <div className="setup-confirm-buttons">
              <button
                type="button"
                className={confirms[q.id] === true ? "btn is-active" : "btn btn-secondary"}
                onClick={() => setConfirm(q.id, true)}
              >
                Yes
              </button>
              <button
                type="button"
                className={confirms[q.id] === false ? "btn is-active" : "btn btn-secondary"}
                onClick={() => setConfirm(q.id, false)}
              >
                No
              </button>
            </div>
            {confirms[q.id] === true ? <p className="hint">You said yes — we do not auto-check this.</p> : null}
          </StackBlock>
        ))}

        <button type="button" className="btn btn-secondary setup-didnt-work" onClick={() => setShowFixes((v) => !v)}>
          It didn&apos;t work
        </button>
        {showFixes ? (
          <ul className="setup-req">
            {step.didntWork.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}

        {step.showRebootHelp ? <RebootHelp /> : null}
      </article>

      <nav className="setup-wizard-nav" aria-label="Wizard steps">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={stepIndex === 0}
          onClick={() => setStepIndex(stepIndex - 1)}
        >
          Back
        </button>
        <button
          type="button"
          className="btn"
          disabled={stepIndex >= OWNER_STEP_COUNT - 1}
          onClick={() => setStepIndex(stepIndex + 1)}
        >
          Next
        </button>
      </nav>

      <section className="stack setup-faq">
        <h2 className="display setup-section-title">Common problems</h2>
        {OWNER_FAQ.map((item) => (
          <details key={item.question} className="panel setup-faq-item">
            <summary>{item.question}</summary>
            <p>{item.answer}</p>
          </details>
        ))}
      </section>

      <RebootHelp />
  </>
  );
}

function TechnicianView({
  techMode,
  setTechMode,
  checks,
  toggleCheck,
  downloadIndex,
  openId,
  setOpenId,
}: {
  techMode: "android" | "gateway";
  setTechMode: (m: "android" | "gateway") => void;
  checks: Record<string, boolean>;
  toggleCheck: (id: string) => void;
  downloadIndex: Map<string, DownloadMeta>;
  openId: string | null;
  setOpenId: (id: string | null) => void;
}) {
  const steps = techMode === "android" ? getAndroidTechSteps() : getGatewayTechSteps();
  const requirements = techMode === "android" ? ANDROID_TECH_REQUIREMENTS : GATEWAY_TECH_REQUIREMENTS;
  const done = steps.filter((s) => checks[s.id]).length;
  const defaultOpen = steps.find((s) => !checks[s.id])?.id ?? steps[steps.length - 1]?.id;
  const activeOpen = openId ?? defaultOpen;

  return (
  <>
      <PageHeader
        title="Technician setup"
        description="Server, relay, laptop link, firewall, certificates, and phone tuning. Done once by the installer."
        actions={
          <Link className="btn btn-secondary" href="/admin/setup-guide">
            Connect your phone
          </Link>
        }
      />

      <StackBlock>
        <div className="setup-tabs" role="tablist" aria-label="Technician path">
          <button
            type="button"
            role="tab"
            aria-selected={techMode === "android"}
            className={techMode === "android" ? "is-active" : ""}
            onClick={() => setTechMode("android")}
          >
            Shop phone
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={techMode === "gateway"}
            className={techMode === "gateway" ? "is-active" : ""}
            onClick={() => setTechMode("gateway")}
          >
            GSM gateway
          </button>
        </div>
        <p className="hint setup-section-progress">
          {done} of {steps.length} marked on this device
        </p>
        <p className="hint setup-one-phone-note">{TECH_ONE_PHONE_NOTE}</p>
        <ul className="setup-req">
          {requirements.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        {steps.map((step, i) => (
          <TechStepCard
            key={step.id}
            step={step}
            index={i}
            checked={Boolean(checks[step.id])}
            open={step.id === activeOpen}
            onOpen={() => setOpenId(step.id)}
            onToggleCheck={() => toggleCheck(step.id)}
            downloadIndex={downloadIndex}
          />
        ))}
      </StackBlock>
  </>
  );
}

export function SetupGuidePage() {
  const searchParams = useSearchParams();
  const viewTechnician = searchParams?.get("view") === "technician";

  const [stepIndex, setStepIndexState] = useState(0);
  const [confirms, setConfirmsState] = useState<Record<string, boolean | null>>({});
  const [techMode, setTechMode] = useState<"android" | "gateway">("android");
  const [techChecks, setTechChecks] = useState<Record<string, boolean>>({});
  const [openTechId, setOpenTechId] = useState<string | null>(null);

  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [ami, setAmi] = useState<"up" | "down" | "unknown">("unknown");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [agentCount, setAgentCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [downloadIndex, setDownloadIndex] = useState<Map<string, DownloadMeta>>(new Map());

  const setStepIndex = useCallback((n: number) => {
    const clamped = Math.max(0, Math.min(OWNER_STEP_COUNT - 1, n));
    setStepIndexState(clamped);
    saveJson(ownerStepStorageKey(), clamped);
  }, []);

  const setConfirm = useCallback((id: string, value: boolean) => {
    setConfirmsState((prev) => {
      const next = { ...prev, [id]: value };
      saveJson(ownerConfirmStorageKey(), next);
      return next;
    });
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [gatewayData, board, agents] = await Promise.all([
        api<GatewayStatus>("/api/admin/gateway"),
        api<{ channels: Channel[]; ami: "up" | "down" }>("/api/channels"),
        api<{ agents: AgentUser[] }>("/api/admin/agents"),
      ]);
      setGateway(gatewayData);
      setChannels(board.channels);
      setAmi(board.ami);
      setAgentCount(agents.agents.length);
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
    void api<{ files: DownloadMeta[] }>("/api/admin/setup-downloads")
      .then((data) => {
        setDownloadIndex(new Map(data.files.map((file) => [file.id, file])));
      })
      .catch(() => setDownloadIndex(new Map()));
  }, []);

  useEffect(() => {
    setStepIndexState(loadJson(ownerStepStorageKey(), 0));
    setConfirmsState(loadJson<Record<string, boolean | null>>(ownerConfirmStorageKey(), {}));
  }, []);

  useEffect(() => {
    setTechChecks(loadJson(techStepStorageKey(techMode), {}));
    setOpenTechId(null);
  }, [techMode]);

  const toggleTechCheck = (id: string) => {
    setTechChecks((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveJson(techStepStorageKey(techMode), next);
      return next;
    });
  };

  const configuredLines = useMemo(() => channels.filter((c) => c.e164).length, [channels]);
  const installerBlocked = !loading && !gateway?.infinix?.ready;

  return (
    <div className="admin-page stack setup-guide-page">
      {viewTechnician ? (
        <TechnicianView
          techMode={techMode}
          setTechMode={setTechMode}
          checks={techChecks}
          toggleCheck={toggleTechCheck}
          downloadIndex={downloadIndex}
          openId={openTechId}
          setOpenId={setOpenTechId}
        />
      ) : (
        <OwnerWizardView
          stepIndex={stepIndex}
          setStepIndex={setStepIndex}
          confirms={confirms}
          setConfirm={setConfirm}
          downloadIndex={downloadIndex}
          gateway={gateway}
          ami={ami}
          loading={loading}
          configuredLines={configuredLines}
          agentCount={agentCount}
          installerBlocked={installerBlocked}
        />
      )}
    </div>
  );
}
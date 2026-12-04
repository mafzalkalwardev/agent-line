"use client";

import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../api";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { PageHeader } from "../ui/page-header";
import { useToast } from "../ui/toast";

type Transport = "udp" | "tcp" | "tls";
type GatewayPhone = {
  slot: number;
  username: string;
  transport: Transport;
  enabled: boolean;
  activated?: boolean;
  passwordSet?: boolean;
  tokenExpiresAt?: string | null;
  registration: "registered" | "unregistered";
  address: string | null;
  lastSeen: string | null;
  simNumber: string;
  summary?: HealthSummary;
  reportedAt?: string | null;
  outboundSimSlot?: number;
  reasons?: string[];
};
type HealthSummary = "ok" | "capture_degraded" | "call_audio" | "sip_down" | "offline" | "unknown";
type GatewayPhoneHealth = {
  slot: number;
  username: string;
  summary: HealthSummary;
  reportedAt: string | null;
  latest: {
    appVersion?: string;
    android?: string;
    manufacturer?: string;
    model?: string;
    shizuku?: string;
    shizukuError?: string | null;
    shizukuStep?: string | null;
    capture?: boolean | null;
    dialer?: boolean | null;
    dozeAllowlisted?: boolean | null;
    sipRegistered?: boolean | null;
    sipReason?: string | null;
    network?: string | null;
    batteryLevel?: number | null;
    ignoringBatteryOptimizations?: boolean | null;
    powerSave?: boolean | null;
    sims?: { slot: number; carrier: string }[];
    audioMethod?: string | null;
    audioFailure?: string | null;
    audioSetting?: string | null;
    manageOngoingCalls?: boolean | null;
    companionOverride?: boolean | null;
    pstnInterceptable?: boolean | null;
    interceptPermission?: boolean | null;
    redirectAudio?: boolean | null;
    redirectionBlocked?: boolean | null;
    pstnProbe?: string | null;
    logs?: string[];
  } | null;
  history: { reportedAt: string; summary: HealthSummary }[];
  reasons?: string[];
};
type HealthCommand = "report" | "retry_shizuku" | "reregister_sip";
type Provisioning = {
  slot: number;
  username: string;
  transport: Transport;
  host: string;
  port: number;
  expiresAt: string;
  qrPayload: string;
};
type GatewayApp = {
  ready: boolean;
  version: string;
  versionCode: number;
  sha256: string;
  size: number;
  filename: string;
  downloadPath: string;
};
type GatewayInvite = { slot: number; username: string; expiresAt: string; url: string };
type OneTimePassword = { slot: number; username: string; password: string; transport?: Transport };

function sipPortFor(transport: Transport | undefined): string {
  return transport === "tls" ? "5061" : "5060";
}

const UDP_PORT_WARNING = "UDP uses port 5060, which is blocked on many networks. The phone may never register. TLS on port 5061 is the path that works.";

const FALLBACK_PHONE_DEFAULTS = {
  transport: "tls" as const,
  host: "agentline.induswebagency.com",
  tlsPort: 5061,
  udpPort: 5060,
};

function errorText(error: unknown, fallback: string, conflictMessage = "This line is unavailable for that action. Refresh the list and try again."): string {
  if (error instanceof ApiError && error.status === 409) {
    return conflictMessage;
  }
  return error instanceof Error ? error.message : fallback;
}

function dateTime(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function relativeTime(value: string | null): string {
  if (!value) return "Never";
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return value;
  const seconds = (timestamp - Date.now()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000], ["month", 2_592_000], ["week", 604_800],
    ["day", 86_400], ["hour", 3_600], ["minute", 60], ["second", 1],
  ];
  const [unit, size] = units.find(([, secondsPerUnit]) => Math.abs(seconds) >= secondsPerUnit) ?? ["second", 1];
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(seconds / size), unit);
}

function healthSummaryLabel(summary: HealthSummary | undefined): string {
  if (summary === "ok") return "OK";
  if (summary === "capture_degraded") return "Capture degraded";
  if (summary === "call_audio") return "Call audio";
  if (summary === "sip_down") return "SIP down";
  return summary === "offline" ? "Offline" : "Unknown";
}

function healthSummaryTone(summary: HealthSummary | undefined): "success" | "warn" | "danger" | "neutral" {
  if (summary === "ok") return "success";
  if (summary === "capture_degraded" || summary === "call_audio") return "warn";
  if (summary === "sip_down") return "danger";
  return "neutral";
}

function stateLabel(value: boolean | null | undefined, trueLabel = "Yes", falseLabel = "No"): string {
  return value == null ? "Unknown" : value ? trueLabel : falseLabel;
}

function Modal({ title, onClose, children, className = "" }: { title: string; onClose: () => void; children: React.ReactNode; className?: string }) {
  const titleId = `gateway-modal-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <div className="gateway-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className={`panel gateway-modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="gateway-modal-heading">
          <h2 id={titleId} className="display">{title}</h2>
          <button type="button" className="btn-quiet gateway-modal-close" aria-label="Close dialog" onClick={onClose}>×</button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function GatewayPhonesPage() {
  const { push: toast } = useToast();
  const [phones, setPhones] = useState<GatewayPhone[]>([]);
  const [phoneDefaults, setPhoneDefaults] = useState(FALLBACK_PHONE_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [appInfo, setAppInfo] = useState<GatewayApp | null>(null);
  const [appError, setAppError] = useState("");
  const [inviteBySlot, setInviteBySlot] = useState<Record<number, GatewayInvite>>({});
  const [copiedInviteSlot, setCopiedInviteSlot] = useState<number | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newSlot, setNewSlot] = useState(1);
  const [newTransport, setNewTransport] = useState<Transport>("tls");
  const [modalError, setModalError] = useState("");
  const [oneTimePassword, setOneTimePassword] = useState<OneTimePassword | null>(null);
  const [copied, setCopied] = useState(false);
  const [provisioning, setProvisioning] = useState<Provisioning | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<GatewayPhone | null>(null);
  const [healthSlot, setHealthSlot] = useState<number | null>(null);
  const [healthData, setHealthData] = useState<GatewayPhoneHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthRefreshing, setHealthRefreshing] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [healthCommandError, setHealthCommandError] = useState("");
  const [healthCommandBusy, setHealthCommandBusy] = useState<HealthCommand | null>(null);
  const inFlight = useRef(false);

  const freeSlots = useMemo(() => Array.from({ length: 10 }, (_, index) => index + 1).filter((slot) => !phones.some((phone) => phone.slot === slot)), [phones]);

  const loadPhones = useCallback(async (background = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (background) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api<{ phones: GatewayPhone[]; defaults?: typeof FALLBACK_PHONE_DEFAULTS }>("/api/admin/gateway-phones");
      setPhones([...result.phones].sort((a, b) => a.slot - b.slot));
      if (result.defaults?.host) setPhoneDefaults(result.defaults);
      setPageError("");
    } catch (error) {
      setPageError(errorText(error, "Gateway phones could not be loaded."));
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPhones();
    void api<GatewayApp>("/api/gateway/app")
      .then((result) => { setAppInfo(result); setAppError(""); })
      .catch((error: unknown) => setAppError(errorText(error, "Gateway app availability could not be checked.")));
    const timer = window.setInterval(() => void loadPhones(true), 15_000);
    return () => window.clearInterval(timer);
  }, [loadPhones]);

  useEffect(() => {
    if (healthSlot === null) return;
    let active = true;
    let timer: number | undefined;

    async function refreshHealth(background = false) {
      if (!active) return;
      if (background) setHealthRefreshing(true);
      else setHealthLoading(true);
      try {
        const result = await api<GatewayPhoneHealth>(`/api/admin/gateway-phones/${healthSlot}/health`);
        if (active) {
          setHealthData(result);
          setHealthError("");
        }
      } catch (error) {
        if (active) setHealthError(errorText(error, "Phone health could not be loaded."));
      } finally {
        if (active) {
          setHealthLoading(false);
          setHealthRefreshing(false);
          timer = window.setTimeout(() => void refreshHealth(true), 30_000);
        }
      }
    }

    void refreshHealth();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [healthSlot]);

  useEffect(() => {
    if (freeSlots.length && !freeSlots.includes(newSlot)) setNewSlot(freeSlots[0]);
  }, [freeSlots, newSlot]);

  function closePassword() {
    setOneTimePassword(null);
    setCopied(false);
  }

  async function copyPassword() {
    if (!oneTimePassword) return;
    try {
      await navigator.clipboard.writeText(oneTimePassword.password);
      setCopied(true);
    } catch {
      setModalError("Copy was blocked by this browser. Select and copy the password manually.");
    }
  }

  async function addPhone(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("add");
    setModalError("");
    setPageError("");
    try {
      const result = await api<{ phone: GatewayPhone; password: string }>("/api/admin/gateway-phones", {
        method: "POST",
        body: JSON.stringify({ slot: newSlot, transport: newTransport }),
      });
      setPhones((current) => [...current.filter((phone) => phone.slot !== result.phone.slot), result.phone].sort((a, b) => a.slot - b.slot));
      setShowAdd(false);
      setOneTimePassword({ slot: result.phone.slot, username: result.phone.username, password: result.password, transport: result.phone.transport });
      setCopied(false);
      setNotice(`Gateway phone gw${String(result.phone.slot).padStart(2, "0")} created.`);
    } catch (error) {
      setModalError(errorText(error, "Gateway phone could not be created.", "This line already has a gateway phone. Refresh the list and choose a free line."));
    } finally {
      setBusy(null);
    }
  }

  async function resetPassword(phone: GatewayPhone) {
    setBusy(`password-${phone.slot}`);
    setPageError("");
    setNotice("");
    setModalError("");
    try {
      const result = await api<{ slot: number; username: string; password: string }>(`/api/admin/gateway-phones/${phone.slot}/password`, { method: "POST" });
      setOneTimePassword({ slot: result.slot, username: result.username, password: result.password, transport: phone.transport });
      setCopied(false);
    } catch (error) {
      setPageError(errorText(error, "Password could not be reset."));
    } finally {
      setBusy(null);
    }
  }

  async function changeTransport(phone: GatewayPhone, transport: Transport) {
    if (transport === phone.transport) return;
    setBusy(`transport-${phone.slot}`);
    setPageError("");
    setNotice("");
    try {
      const result = await api<{ phone: GatewayPhone; url: string; expiresAt: string; username: string }>(`/api/admin/gateway-phones/${phone.slot}/transport`, {
        method: "POST",
        body: JSON.stringify({ transport }),
      });
      setPhones((current) => current.map((item) => item.slot === phone.slot ? { ...item, ...result.phone } : item));
      setInviteBySlot((current) => ({ ...current, [phone.slot]: { slot: phone.slot, username: result.username, expiresAt: result.expiresAt, url: result.url } }));
      const udpWarning = transport === "udp" ? ` ${UDP_PORT_WARNING}` : "";
      setNotice(`Line ${phone.slot} now uses ${transport.toUpperCase()} on port ${sipPortFor(transport)}. A new invite link is ready.${udpWarning}`);
    } catch (error) {
      setPageError(errorText(error, `Line ${phone.slot} could not switch to ${transport.toUpperCase()}.`));
    } finally {
      setBusy(null);
    }
  }

  async function changeOutboundSim(phone: GatewayPhone, outboundSimSlot: number) {
    if (outboundSimSlot === (phone.outboundSimSlot ?? 0)) return;
    setBusy(`sim-${phone.slot}`);
    setPageError("");
    setNotice("");
    try {
      const result = await api<{ phone: GatewayPhone }>(`/api/admin/gateway-phones/${phone.slot}/outbound-sim`, {
        method: "POST",
        body: JSON.stringify({ outboundSimSlot }),
      });
      setPhones((current) => current.map((item) => item.slot === phone.slot ? { ...item, ...result.phone } : item));
      setNotice(`Line ${phone.slot} places outbound calls on SIM ${outboundSimSlot + 1}.`);
    } catch (error) {
      setPageError(errorText(error, `Line ${phone.slot} could not change its outbound SIM.`));
    } finally {
      setBusy(null);
    }
  }

  async function setEnabled(phone: GatewayPhone, enabled: boolean) {
    setBusy(`enabled-${phone.slot}`);
    setPageError("");
    setNotice("");
    try {
      const result = await api<{ phone: GatewayPhone }>(`/api/admin/gateway-phones/${phone.slot}/${enabled ? "enable" : "disable"}`, { method: "POST" });
      setPhones((current) => current.map((item) => item.slot === phone.slot ? { ...item, ...result.phone } : item));
      setNotice(`Line ${phone.slot} ${enabled ? "enabled" : "disabled"}.`);
    } catch (error) {
      setPageError(errorText(error, `Line ${phone.slot} could not be ${enabled ? "enabled" : "disabled"}.`));
    } finally {
      setBusy(null);
    }
  }

  async function deletePhone() {
    if (!confirmDelete) return;
    const phone = confirmDelete;
    setBusy(`delete-${phone.slot}`);
    setPageError("");
    setNotice("");
    try {
      const removed = await api<{ ok: true; unassigned?: string[] }>(`/api/admin/gateway-phones/${phone.slot}`, { method: "DELETE" });
      setPhones((current) => current.filter((item) => item.slot !== phone.slot));
      setInviteBySlot((current) => {
        const next = { ...current };
        delete next[phone.slot];
        return next;
      });
      if (copiedInviteSlot === phone.slot) setCopiedInviteSlot(null);
      const names = removed.unassigned ?? [];
      setNotice(names.length
        ? `Gateway phone on line ${phone.slot} deleted. Unassigned: ${names.join(", ")}.`
        : `Gateway phone on line ${phone.slot} deleted.`);
      setConfirmDelete(null);
    } catch (error) {
      setPageError(errorText(error, `Gateway phone on line ${phone.slot} could not be deleted.`));
    } finally {
      setBusy(null);
    }
  }

  async function makeQr(phone: GatewayPhone) {
    setBusy(`qr-${phone.slot}`);
    setPageError("");
    setNotice("");
    try {
      const result = await api<Provisioning & { token: string }>(`/api/admin/gateway-phones/${phone.slot}/provision`, {
        method: "POST",
        body: JSON.stringify({ transport: phone.transport }),
      });
      setProvisioning({
        slot: result.slot,
        username: result.username,
        transport: result.transport,
        host: result.host,
        port: result.port,
        expiresAt: result.expiresAt,
        qrPayload: result.qrPayload,
      });
    } catch (error) {
      setPageError(errorText(error, `A provisioning QR could not be created for line ${phone.slot}.`));
    } finally {
      setBusy(null);
    }
  }

  async function createInvite(phone: GatewayPhone) {
    setBusy(`invite-${phone.slot}`);
    setPageError("");
    setNotice("");
    try {
      const invite = await api<GatewayInvite>(`/api/admin/gateway-phones/${phone.slot}/invite`, { method: "POST" });
      setInviteBySlot((current) => ({ ...current, [phone.slot]: invite }));
      try {
        await navigator.clipboard.writeText(invite.url);
        setCopiedInviteSlot(phone.slot);
        setNotice(`Invite link for ${invite.username} copied. It expires ${dateTime(invite.expiresAt)}.`);
      } catch {
        setCopiedInviteSlot(null);
        setNotice(`Invite link created for ${invite.username}. Copy it from the row below; it expires ${dateTime(invite.expiresAt)}.`);
      }
    } catch (error) {
      setPageError(errorText(error, `An invite link could not be created for line ${phone.slot}.`));
    } finally {
      setBusy(null);
    }
  }

  async function copyInvite(invite: GatewayInvite) {
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopiedInviteSlot(invite.slot);
      setNotice(`Invite link for ${invite.username} copied.`);
      setPageError("");
    } catch {
      setPageError("Clipboard access was blocked. Select the invite URL in its row and copy it manually.");
    }
  }

  async function revokeInvite(phone: GatewayPhone) {
    setBusy(`revoke-${phone.slot}`);
    setPageError("");
    setNotice("");
    try {
      const result = await api<{ revoked: boolean }>(`/api/admin/gateway-phones/${phone.slot}/invite`, { method: "DELETE" });
      setInviteBySlot((current) => {
        const next = { ...current };
        delete next[phone.slot];
        return next;
      });
      setCopiedInviteSlot(null);
      setNotice(result.revoked
        ? `Invite for line ${phone.slot} revoked. Any unused setup QR for that line was revoked too.`
        : `There was no active invite for line ${phone.slot}.`);
    } catch (error) {
      setPageError(errorText(error, `Invite for line ${phone.slot} could not be revoked.`));
    } finally {
      setBusy(null);
    }
  }

  function downloadApp() {
    if (appInfo?.ready && appInfo.downloadPath) window.location.assign(appInfo.downloadPath);
  }

  function openHealth(phone: GatewayPhone) {
    setHealthData(null);
    setHealthError("");
    setHealthCommandError("");
    setHealthSlot(phone.slot);
  }

  async function queueHealthCommand(command: HealthCommand) {
    if (healthSlot === null) return;
    setHealthCommandBusy(command);
    setHealthCommandError("");
    try {
      await api<{ id: number; command: HealthCommand }>(`/api/admin/gateway-phones/${healthSlot}/commands`, {
        method: "POST",
        body: JSON.stringify({ command }),
      });
      const label = command === "retry_shizuku" ? "Retry Shizuku" : command === "reregister_sip" ? "Re-register SIP" : "Health report";
      toast(`${label} queued for line ${healthSlot}.`);
    } catch (error) {
      setHealthCommandError(error instanceof Error ? error.message : "The command could not be queued.");
    } finally {
      setHealthCommandBusy(null);
    }
  }

  return (
    <div className="admin-page stack gateway-phones-page">
      <PageHeader
        title="Gateway phones"
        description="Manage SIP accounts for phones connected to each GSM SIM line. Registration status refreshes every 15 seconds."
        actions={<div className="gateway-header-actions">
          <Button variant="secondary" onClick={downloadApp} disabled={!appInfo?.ready || !appInfo.downloadPath}>Download app</Button>
          <Button variant="primary" onClick={() => { setModalError(""); setPageError(""); setNotice(""); setShowAdd(true); }} disabled={freeSlots.length === 0}>Add phone</Button>
        </div>}
      />

      <section className={`panel gateway-app-status ${appInfo?.ready ? "is-ready" : ""}`} aria-label="Gateway app download">
        <div className="gateway-app-copy">
          <strong>Gateway app</strong>
          {appInfo?.ready ? <p className="hint">Version {appInfo.version} · SHA-256 <code>{appInfo.sha256}</code></p> : null}
          {appError ? <p className="error" role="alert">{appError}</p> : null}
          {!appError && !appInfo ? <p className="hint">Checking whether the app download is ready…</p> : null}
          {appInfo && !appInfo.ready ? <p className="hint" role="status">The app download is not ready on this server yet. The download button is disabled until the APK is published.</p> : null}
        </div>
        <Badge tone={appInfo?.ready ? "success" : "neutral"}>{appInfo?.ready ? "Ready" : "Not published"}</Badge>
      </section>

      {pageError ? <p className="error gateway-feedback" role="alert">{pageError}</p> : null}
      {notice ? <p className="success-message gateway-feedback" role="status">{notice}</p> : null}

      <section className="panel gateway-table-panel" aria-label="Gateway phone accounts">
        <div className="gateway-table-status"><span>{phones.length} of 10 lines assigned</span><span>{refreshing ? "Refreshing…" : "Refreshes every 15 seconds"}</span></div>
        <div className="gateway-table-scroll">
          <table className="gateway-table">
            <thead><tr>
              <th scope="col">Line / slot</th><th scope="col">Username</th><th scope="col">SIM number</th><th scope="col">Transport</th><th scope="col">Outbound SIM</th><th scope="col">Enabled</th><th scope="col">Registration</th><th scope="col">Health</th><th scope="col">IP address</th><th scope="col">Last seen</th><th scope="col">Actions</th>
            </tr></thead>
            <tbody>
              {phones.map((phone) => {
                const rowBusy = busy?.endsWith(`-${phone.slot}`) ?? false;
                return <tr key={phone.slot}>
                  <th scope="row">Line {phone.slot} <span className="hint">(slot {phone.slot})</span></th>
                  <td className="gateway-username">{phone.username}</td>
                  <td>{phone.simNumber || <span className="hint">Not set</span>}</td>
                  <td>
                    <label className="sr-only" htmlFor={`gateway-transport-${phone.slot}`}>Transport for line {phone.slot}</label>
                    <select id={`gateway-transport-${phone.slot}`} value={phone.transport} disabled={rowBusy} onChange={(event) => void changeTransport(phone, event.target.value as Transport)}>
                      <option value="tls">TLS</option>
                      <option value="udp">UDP</option>
                      <option value="tcp">TCP</option>
                    </select>
                  </td>
                  <td>
                    <label className="sr-only" htmlFor={`gateway-outbound-sim-${phone.slot}`}>Outbound SIM for line {phone.slot}</label>
                    <select id={`gateway-outbound-sim-${phone.slot}`} value={phone.outboundSimSlot ?? 0} disabled={rowBusy} onChange={(event) => void changeOutboundSim(phone, Number(event.target.value))}>
                      <option value={0}>SIM 1</option>
                      <option value={1}>SIM 2</option>
                    </select>
                  </td>
                  <td><Badge tone={phone.enabled ? "success" : "neutral"}>{phone.enabled ? "Enabled" : "Disabled"}</Badge></td>
                  <td><Badge tone={phone.registration === "registered" && phone.enabled ? "success" : "neutral"}>{phone.registration === "registered" && phone.enabled ? "Online" : "Offline"}</Badge></td>
                  <td>
                    <Badge tone={healthSummaryTone(phone.summary)}>{healthSummaryLabel(phone.summary)}</Badge>
                    {phone.reasons?.length ? <ul className="gateway-health-reasons">{phone.reasons.map((line) => <li key={line}>{line}</li>)}</ul> : null}
                  </td>
                  <td>{phone.address || "—"}</td>
                  <td title={dateTime(phone.lastSeen)}>{relativeTime(phone.lastSeen)}</td>
                  <td><div className="gateway-row-actions">
                    <Button disabled={rowBusy || !phone.enabled} onClick={() => void makeQr(phone)}>{busy === `qr-${phone.slot}` ? "Creating…" : "Show QR"}</Button>
                    <Button disabled={rowBusy} onClick={() => void createInvite(phone)}>{busy === `invite-${phone.slot}` ? "Creating…" : "Copy invite link"}</Button>
                    <Button disabled={rowBusy} onClick={() => void revokeInvite(phone)}>{busy === `revoke-${phone.slot}` ? "Revoking…" : "Revoke invite"}</Button>
                    <Button disabled={rowBusy} onClick={() => void resetPassword(phone)}>{busy === `password-${phone.slot}` ? "Resetting…" : "Reset password"}</Button>
                    <Button disabled={rowBusy} onClick={() => void setEnabled(phone, !phone.enabled)}>{busy === `enabled-${phone.slot}` ? "Updating…" : phone.enabled ? "Disable" : "Enable"}</Button>
                    <Button disabled={rowBusy} onClick={() => openHealth(phone)}>Health</Button>
                    <Button variant="danger" disabled={rowBusy} onClick={() => { setPageError(""); setConfirmDelete(phone); }}>Delete</Button>
                    {inviteBySlot[phone.slot] ? <div className="gateway-invite-inline">
                      <label className="sr-only" htmlFor={`gateway-invite-${phone.slot}`}>Invite link for line {phone.slot}</label>
                      <input id={`gateway-invite-${phone.slot}`} readOnly value={inviteBySlot[phone.slot].url} onFocus={(event) => event.currentTarget.select()} />
                      <Button onClick={() => void copyInvite(inviteBySlot[phone.slot])}>{copiedInviteSlot === phone.slot ? "Copied" : "Copy again"}</Button>
                      <a className="button-link" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(inviteBySlot[phone.slot].url)}`}>Share on WhatsApp</a>
                    </div> : null}
                  </div></td>
                </tr>;
              })}
              {!loading && phones.length === 0 ? <tr><td colSpan={11} className="empty-state">No gateway phones yet. Add a phone to provision the first line.</td></tr> : null}
              {loading ? <tr><td colSpan={11} className="empty-state">Loading gateway phones…</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      {healthSlot !== null ? <Modal title={`Phone health · line ${healthSlot}`} onClose={() => setHealthSlot(null)} className="gateway-health-modal">
        <div className="gateway-modal-body stack">
          <div className="gateway-health-heading">
            <p className="hint">{healthData?.username ?? `gw${String(healthSlot).padStart(2, "0")}`} · {healthRefreshing ? "Refreshing…" : "Auto-refreshes every 30 seconds"}</p>
            {healthData ? <Badge tone={healthSummaryTone(healthData.summary)}>{healthSummaryLabel(healthData.summary)}</Badge> : null}
          </div>
          {healthError ? <p className="error" role="alert">{healthError}</p> : null}
          {healthLoading && !healthData ? <p className="hint" role="status">Loading phone health…</p> : null}
          {healthData && !healthData.latest ? <p className="warning-banner" role="status">This phone has not sent a health report yet.</p> : null}
          {healthData?.reasons?.length ? <ul className="gateway-health-reasons" aria-label="Health report in plain words">{healthData.reasons.map((line) => <li key={line}>{line}</li>)}</ul> : null}
          {healthData?.latest ? <>
            <section className="gateway-health-section" aria-labelledby="gateway-health-current">
              <h3 id="gateway-health-current">Current report <span className="hint">{healthData.reportedAt ? dateTime(healthData.reportedAt) : "No report time"}</span></h3>
              <dl className="gateway-health-grid">
                <div><dt>App version</dt><dd>{healthData.latest.appVersion || "Unknown"}</dd></div>
                <div><dt>Android</dt><dd>{healthData.latest.android || "Unknown"}</dd></div>
                <div><dt>Device</dt><dd>{[healthData.latest.manufacturer, healthData.latest.model].filter(Boolean).join(" ") || "Unknown"}</dd></div>
                <div><dt>Shizuku</dt><dd>{healthData.latest.shizuku || "Unknown"}</dd></div>
                <div><dt>Shizuku step</dt><dd>{healthData.latest.shizukuStep || "Not reported"}</dd></div>
                <div className="gateway-health-wide"><dt>Shizuku last error</dt><dd>{healthData.latest.shizukuError || "None reported"}</dd></div>
                <div><dt>Capture</dt><dd>{stateLabel(healthData.latest.capture, "Available", "Degraded")}</dd></div>
                <div><dt>Dialer role</dt><dd>{stateLabel(healthData.latest.dialer, "Granted", "Not granted")}</dd></div>
                <div><dt>Doze allowlisted</dt><dd>{stateLabel(healthData.latest.dozeAllowlisted)}</dd></div>
                <div><dt>SIP</dt><dd>{stateLabel(healthData.latest.sipRegistered, "Registered", "Down")}</dd></div>
                <div className="gateway-health-wide"><dt>SIP reason</dt><dd>{healthData.latest.sipReason || "None reported"}</dd></div>
                <div><dt>Network</dt><dd>{healthData.latest.network || "Unknown"}</dd></div>
                <div><dt>Battery</dt><dd>{healthData.latest.batteryLevel == null ? "Unknown" : `${healthData.latest.batteryLevel}%`}</dd></div>
                <div><dt>Ignoring battery optimizations</dt><dd>{stateLabel(healthData.latest.ignoringBatteryOptimizations)}</dd></div>
                <div><dt>Power save</dt><dd>{stateLabel(healthData.latest.powerSave)}</dd></div>
                <div className="gateway-health-wide"><dt>SIM</dt><dd>{healthData.latest.sims?.length ? healthData.latest.sims.map((sim) => `SIM ${sim.slot + 1}: ${sim.carrier || "Unknown carrier"}`).join(" · ") : "No SIM details reported"}</dd></div>
                <div><dt>Saved audio method</dt><dd>{healthData.latest.audioSetting || "Not reported"}</dd></div>
                <div><dt>Call audio</dt><dd>{healthData.latest.audioMethod || "Not reported"}</dd></div>
                <div className="gateway-health-wide"><dt>Call audio failure</dt><dd>{healthData.latest.audioFailure || "None reported"}</dd></div>
                <div><dt>pstn_interceptable</dt><dd>{stateLabel(healthData.latest.pstnInterceptable)}</dd></div>
                <div><dt>manage_ongoing_calls</dt><dd>{stateLabel(healthData.latest.manageOngoingCalls)}</dd></div>
                <div><dt>interception permission</dt><dd>{stateLabel(healthData.latest.interceptPermission, "Held", "Missing")}</dd></div>
                <div><dt>redirect_audio</dt><dd>{healthData.latest.redirectionBlocked ? "Blocked" : stateLabel(healthData.latest.redirectAudio, "Available", "Unavailable")}</dd></div>
                <div className="gateway-health-wide"><dt>PSTN probe</dt><dd>{healthData.latest.pstnProbe || "Not reported"}</dd></div>
                <div><dt>companion_override</dt><dd>{stateLabel(healthData.latest.companionOverride)}</dd></div>
              </dl>
            </section>

            <section className="gateway-health-section" aria-labelledby="gateway-health-logs">
              <h3 id="gateway-health-logs">Phone log tail</h3>
              <pre className="gateway-health-logs">{healthData.latest.logs?.length ? healthData.latest.logs.join("\n") : "No log lines reported."}</pre>
            </section>
          </> : null}
          {healthData ? <section className="gateway-health-section" aria-labelledby="gateway-health-history">
            <h3 id="gateway-health-history">Health history</h3>
            {healthData.history.length ? <ol className="gateway-health-history">
              {healthData.history.map((item, index) => <li key={`${item.reportedAt}-${index}`}>
                <time dateTime={item.reportedAt}>{dateTime(item.reportedAt)}</time>
                <Badge tone={healthSummaryTone(item.summary)}>{healthSummaryLabel(item.summary)}</Badge>
              </li>)}
            </ol> : <p className="hint">No previous reports.</p>}
          </section> : null}
          {healthCommandError ? <p className="error" role="alert">{healthCommandError}</p> : null}
          <div className="gateway-health-commands" aria-label="Phone health commands">
            <Button disabled={healthCommandBusy !== null} onClick={() => void queueHealthCommand("report")}>{healthCommandBusy === "report" ? "Queueing…" : "Request report"}</Button>
            <Button disabled={healthCommandBusy !== null} onClick={() => void queueHealthCommand("retry_shizuku")}>{healthCommandBusy === "retry_shizuku" ? "Queueing…" : "Retry Shizuku"}</Button>
            <Button disabled={healthCommandBusy !== null} onClick={() => void queueHealthCommand("reregister_sip")}>{healthCommandBusy === "reregister_sip" ? "Queueing…" : "Re-register SIP"}</Button>
          </div>
        </div>
      </Modal> : null}

      {showAdd ? <Modal title="Add gateway phone" onClose={() => { if (busy !== "add") { setShowAdd(false); setModalError(""); } }}>
        <form className="gateway-modal-body stack" onSubmit={(event) => void addPhone(event)}>
          <p className="hint">New phones use TLS to {phoneDefaults.host} on port {phoneDefaults.tlsPort}.</p>
          <label className="gateway-form-field">Free line
            <select value={newSlot} onChange={(event) => setNewSlot(Number(event.target.value))} required>
              {freeSlots.map((slot) => <option key={slot} value={slot}>Line {slot} · slot {slot}</option>)}
            </select>
          </label>
          <label className="gateway-form-field">Transport
            <select value={newTransport} onChange={(event) => setNewTransport(event.target.value as Transport)}>
              <option value="tls">TLS</option><option value="udp">UDP</option><option value="tcp">TCP</option>
            </select>
          </label>
          {newTransport === "udp" ? <p className="warning-banner" role="note">{UDP_PORT_WARNING}</p> : null}
          {modalError ? <p className="error" role="alert">{modalError}</p> : null}
          <div className="gateway-modal-actions"><Button onClick={() => setShowAdd(false)} disabled={busy === "add"}>Cancel</Button><Button variant="primary" type="submit" disabled={busy === "add" || freeSlots.length === 0}>{busy === "add" ? "Creating…" : "Create phone"}</Button></div>
        </form>
      </Modal> : null}

      {oneTimePassword ? <Modal title="Save this SIP password" onClose={closePassword}>
        <div className="gateway-modal-body stack">
          <p className="warning-banner" role="note"><strong>You won’t see this password again.</strong> Copy it now and store it in your approved password manager. Closing this dialog clears it from the page.</p>
          <dl className="gateway-credentials">
            <div><dt>Port</dt><dd>{sipPortFor(oneTimePassword.transport)}</dd></div>
            <div><dt>Server</dt><dd>The invite link carries the certificate hostname.</dd></div>
            <div><dt>Username</dt><dd>{oneTimePassword.username}</dd></div><div><dt>Line</dt><dd>{oneTimePassword.slot}</dd></div>
            {oneTimePassword.transport ? <div><dt>Transport</dt><dd>{oneTimePassword.transport.toUpperCase()}</dd></div> : null}
          </dl>
          <label className="gateway-form-field">One-time password<input autoFocus readOnly value={oneTimePassword.password} onFocus={(event) => event.currentTarget.select()} /></label>
          {modalError ? <p className="error" role="alert">{modalError}</p> : null}
          {copied ? <p className="success-message" role="status">Password copied.</p> : null}
          <div className="gateway-modal-actions"><Button onClick={closePassword}>Close and clear</Button><Button variant="primary" onClick={() => void copyPassword()}>{copied ? "Copy again" : "Copy password"}</Button></div>
        </div>
      </Modal> : null}

      {provisioning ? <Modal title={`Provision line ${provisioning.slot}`} onClose={() => setProvisioning(null)} className="gateway-qr-modal">
        <div className="gateway-modal-body stack gateway-qr-content">
          <div className="gateway-qr-code"><QRCodeSVG value={provisioning.qrPayload} size={248} level="M" includeMargin /></div>
          <p className="display gateway-qr-user">{provisioning.username} · {provisioning.transport.toUpperCase()}</p>
          <p className="hint">Scan this QR in the Agent Line Gateway app. This one-time provisioning code expires {dateTime(provisioning.expiresAt)} and can only be used once.</p>
          <p className="hint">SIP server: {provisioning.host}:{provisioning.port}</p>
          <div className="gateway-modal-actions"><Button variant="primary" onClick={() => setProvisioning(null)}>Done</Button></div>
        </div>
      </Modal> : null}

      {confirmDelete ? <Modal title="Delete gateway phone?" onClose={() => { if (busy !== `delete-${confirmDelete.slot}`) setConfirmDelete(null); }}>
        <div className="gateway-modal-body stack">
          <p>Delete <strong>{confirmDelete.username}</strong> on line {confirmDelete.slot}? This removes its SIP account. Desk users assigned to this line are unassigned so their calls do not fail immediately.</p>
          {pageError ? <p className="error" role="alert">{pageError}</p> : null}
          <div className="gateway-modal-actions"><Button onClick={() => setConfirmDelete(null)} disabled={busy === `delete-${confirmDelete.slot}`}>Cancel</Button><Button variant="danger" onClick={() => void deletePhone()} disabled={busy === `delete-${confirmDelete.slot}`}>{busy === `delete-${confirmDelete.slot}` ? "Deleting…" : "Delete phone"}</Button></div>
        </div>
      </Modal> : null}
    </div>
  );
}

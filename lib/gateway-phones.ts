import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import { sipPassword } from "./auth";
import type { AppDb } from "./db";

export const GATEWAY_PHONE_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export type GatewayTransport = "udp" | "tcp" | "tls";

export interface GatewayPhoneAccount {
  slot: number;
  username: string;
  password: string;
  transport: GatewayTransport;
}

export interface GatewayPhoneView {
  slot: number;
  username: string;
  transport: GatewayTransport;
  enabled: boolean;
  activated: boolean;
  passwordSet: boolean;
  tokenExpiresAt: string | null;
  /** From `pjsip show contacts`. Disabled accounts are reported unregistered. */
  registration: "registered" | "unregistered";
  /** Current contact address, such as `203.0.113.8`. Empty when Asterisk has no usable contact. */
  address: string | null;
  /** Last time a usable contact was observed. Stays set after the phone unregisters. */
  lastSeen: string | null;
}

export interface GatewayContact {
  username: string;
  address: string | null;
  registered: boolean;
}

export type InvitePage =
  | { status: "missing" }
  | { status: "revoked" | "expired"; slot: number }
  | { status: "used"; slot: number; username?: string }
  | { status: "ready"; slot: number; username: string; provisionUri: string; expiresAt: string };

interface InviteRow {
  slot: number;
  provision_token: string;
  provision_uri: string;
  expires_at: string;
  revoked_at: string | null;
  consumed_at: string | null;
}

export interface ProvisionTicket {
  slot: number;
  username: string;
  transport: GatewayTransport;
  host: string;
  port: number;
  httpsPort?: number;
  expiresAt: string;
  token: string;
  uri: string;
  qrPayload: string;
}

export interface RedeemedLine {
  username: string;
  password: string;
  host: string;
  port: number;
  transport: GatewayTransport;
  slot: number;
  lineLabel: string;
  simNumber: string;
  tlsVerify: boolean;
}

const TRANSPORTS = new Set<GatewayTransport>(["udp", "tcp", "tls"]);
const REGISTERED_STATES = new Set(["avail", "nonqual", "unknown", "created"]);

export class GatewayPhoneError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function gatewayUsername(slot: number): string {
  return `gw${String(slot).padStart(2, "0")}`;
}

export function assertGatewaySlot(slot: number): number {
  if (!Number.isInteger(slot) || slot < 1 || slot > 10) {
    throw new GatewayPhoneError("Choose a line from 1 to 10.");
  }
  return slot;
}

export function assertTransport(value: string): GatewayTransport {
  const transport = value.trim().toLowerCase();
  if (!TRANSPORTS.has(transport as GatewayTransport)) {
    throw new GatewayPhoneError("Transport must be udp, tcp, or tls.");
  }
  return transport as GatewayTransport;
}

export function assertPublicHost(host: string): string {
  const name = host.trim();
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(name) || name.includes("..")) {
    throw new GatewayPhoneError("That server address cannot be used.");
  }
  return name;
}

export function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[");
}

function configuredPort(raw: string | undefined, fallback: number): number {
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fallback;
}

/** UDP and TCP stay on 5060. TLS is 5061 unless ASTERISK_TLS_PORT overrides it. */
export function gatewaySipPort(transport: string, env: NodeJS.ProcessEnv = process.env): number {
  return assertTransport(transport) === "tls"
    ? configuredPort(env.ASTERISK_TLS_PORT, 5061)
    : configuredPort(env.ASTERISK_SIP_PORT, 5060);
}

/** TLS invites must name the certificate host. An IP will not match a public certificate. */
export function gatewaySipHost(transport: string, candidates: string[]): string {
  const hosts = candidates.map((item) => item.trim()).filter((item) => item && item !== "0.0.0.0");
  if (assertTransport(transport) === "tls") {
    const domain = hosts.find((item) => !isIpLiteral(item));
    if (!domain) throw new GatewayPhoneError("Set ASTERISK_PUBLIC_HOST to the name on the TLS certificate.");
    return assertPublicHost(domain);
  }
  return assertPublicHost(hosts[0] || "127.0.0.1");
}

export function buildProvisionUri(input: {
  host: string;
  port: number;
  username: string;
  transport: string;
  token: string;
  httpsPort?: number;
}): string {
  const query = new URLSearchParams({
    host: input.host,
    port: String(input.port),
    username: input.username,
    transport: input.transport,
    token: input.token,
  });
  if (input.httpsPort && input.httpsPort !== 443) query.set("httpsPort", String(input.httpsPort));
  return `agentline://provision?${query.toString()}`;
}

/** NAT-friendly registration for a phone on mobile data. The laptop `infinix` endpoint is unchanged. */
export function renderGatewayPhones(accounts: GatewayPhoneAccount[]): string {
  if (accounts.length === 0) return "; no agent line gateway phones\n";
  return accounts
    .map((account) => {
      if (!/^gw\d{2}$/.test(account.username)) return `; rejected username for slot ${account.slot}\n`;
      if (!account.password || /[\r\n;#\s]/.test(account.password)) return `; rejected password for ${account.username}\n`;
      const transport = account.transport === "tls" ? "transport-tls" : `transport-${account.transport}`;
      return `; Portal SIM line ${account.slot}. The phone registers from the internet.
[${account.username}]
type=endpoint
transport=${transport}
context=from-gw
aors=${account.username}
auth=${account.username}-auth
identify_by=username
disallow=all
allow=ulaw,alaw
${account.transport === "tls" ? "media_encryption=sdes\nmedia_encryption_optimistic=yes\n" : ""}dtmf_mode=rfc4733
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
media_use_received_transport=yes
rtp_keepalive=5
device_state_busy_at=1

[${account.username}-auth]
type=auth
auth_type=userpass
username=${account.username}
password=${account.password}

[${account.username}]
type=aor
max_contacts=1
remove_existing=yes
qualify_frequency=30
qualify_timeout=3.0
default_expiration=300
minimum_expiration=60
maximum_expiration=3600
`;
    })
    .join("\n");
}

function sipAddress(uri: string): string | null {
  const body = uri.replace(/^sips?:/i, "").split(";")[0] ?? "";
  const at = body.lastIndexOf("@");
  const hostport = at >= 0 ? body.slice(at + 1) : body;
  if (hostport.startsWith("[")) {
    const end = hostport.indexOf("]");
    return end > 1 ? hostport.slice(1, end) : null;
  }
  const host = hostport.split(":")[0] ?? "";
  return host || null;
}

/** Reads `pjsip show contacts` (and the multi-line `pjsip show contact` form). */
export function parseGatewayContacts(listing: string): GatewayContact[] {
  const lines = listing.split(/\r?\n/);
  const byUser = new Map<string, GatewayContact>();
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]?.trim() ?? "";
    const match = line.match(/^Contact:\s+(\S+?)\/(\S+)/i);
    if (!match) continue;
    const username = match[1] ?? "";
    const uri = match[2] ?? "";
    if (!/^gw\d{2}$/.test(username)) continue;
    const tail = line.slice(line.indexOf(uri) + uri.length).trim();
    let status = tail.split(/\s+/).find((word) => /^(Avail|Unavail|NonQual|Unknown|Created|Removed)$/i.test(word)) ?? "";
    if (!status) {
      for (let follow = index + 1; follow < lines.length && follow < index + 12; follow += 1) {
        const next = lines[follow] ?? "";
        if (/^\s*Contact:/i.test(next)) break;
        const named = next.match(/^\s*Status:\s*(\w+)/i);
        if (named?.[1]) {
          status = named[1];
          break;
        }
      }
    }
    const registered = status ? REGISTERED_STATES.has(status.toLowerCase()) : true;
    const contact = { username, address: sipAddress(uri), registered };
    const previous = byUser.get(username);
    if (!previous || (registered && !previous.registered)) byUser.set(username, contact);
  }
  return [...byUser.values()];
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function hashesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

interface PhoneRow {
  slot: number;
  username: string;
  password: string;
  transport: string;
  token_hash: string | null;
  token_expires_at: string | null;
  activated_at: string | null;
  enabled: number;
  last_seen_at: string | null;
  last_address: string | null;
}

export class GatewayPhoneBook {
  constructor(
    private readonly db: Database.Database,
    private readonly now = () => new Date(),
  ) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS gateway_phones (
        slot INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        password TEXT NOT NULL,
        transport TEXT NOT NULL,
        token_hash TEXT,
        token_expires_at TEXT,
        activated_at TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_seen_at TEXT,
        last_address TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    const names = new Set(
      (this.db.prepare("PRAGMA table_info(gateway_phones)").all() as { name: string }[]).map((column) => column.name),
    );
    if (!names.has("enabled")) this.db.exec("ALTER TABLE gateway_phones ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1");
    if (!names.has("last_seen_at")) this.db.exec("ALTER TABLE gateway_phones ADD COLUMN last_seen_at TEXT");
    if (!names.has("last_address")) this.db.exec("ALTER TABLE gateway_phones ADD COLUMN last_address TEXT");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS gateway_invites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slot INTEGER NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        provision_token TEXT NOT NULL,
        provision_uri TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        consumed_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS gateway_invites_slot ON gateway_invites(slot);
    `);
  }

  list(live: GatewayContact[] = []): GatewayPhoneView[] {
    const contacts = new Map(live.map((contact) => [contact.username, contact]));
    return this.rows().map((row) => this.present(row, contacts.get(row.username)));
  }

  /** Lines whose phone should take outbound calls. Disabled rows stay on the laptop path. */
  activeSlots(): number[] {
    return this.rows().filter((row) => row.enabled).map((row) => row.slot);
  }

  accounts(): GatewayPhoneAccount[] {
    return this.rows()
      .filter((row) => row.enabled)
      .map((row) => ({
        slot: row.slot,
        username: row.username,
        password: row.password,
        transport: assertTransport(row.transport),
      }));
  }

  /** Remember phones Asterisk currently lists, so lastSeen survives the next unregistered poll. */
  observe(contacts: { username: string; address: string | null; seenAt: string }[]): void {
    const update = this.db.prepare(
      "UPDATE gateway_phones SET last_seen_at = ?, last_address = COALESCE(?, last_address) WHERE username = ?",
    );
    for (const contact of contacts) {
      if (!/^gw\d{2}$/.test(contact.username)) continue;
      update.run(contact.seenAt, contact.address, contact.username);
    }
  }

  create(input: { slot: number; transport?: string }): { phone: GatewayPhoneView; password: string } {
    const slot = assertGatewaySlot(input.slot);
    const transport = assertTransport(input.transport ?? "tls");
    if (this.row(slot)) throw new GatewayPhoneError(`Line ${slot} already has a gateway phone.`, 409);
    const password = sipPassword();
    const stamp = this.now().toISOString();
    this.db
      .prepare(
        `INSERT INTO gateway_phones (slot, username, password, transport, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(slot, gatewayUsername(slot), password, transport, stamp, stamp);
    const phone = this.present(this.requireRow(slot));
    return { phone, password };
  }

  rotate(slot: number): { slot: number; username: string; password: string } {
    const row = this.requireRow(assertGatewaySlot(slot));
    const password = sipPassword();
    const stamp = this.now().toISOString();
    this.db
      .prepare(
        `UPDATE gateway_phones
         SET password = ?, token_hash = NULL, token_expires_at = NULL, updated_at = ?
         WHERE slot = ?`,
      )
      .run(password, stamp, row.slot);
    return { slot: row.slot, username: row.username, password };
  }

  setTransport(slot: number, transport: string): GatewayPhoneView {
    const target = assertGatewaySlot(slot);
    this.requireRow(target);
    const next = assertTransport(transport);
    this.db.prepare("UPDATE gateway_phones SET transport = ?, updated_at = ? WHERE slot = ?").run(next, this.now().toISOString(), target);
    return this.present(this.requireRow(target));
  }

  /** Transport for a still-valid provisioning token, without consuming it. */
  transportForToken(token: string): GatewayTransport | undefined {
    const row = this.findByToken(token.trim());
    return row ? assertTransport(row.transport) : undefined;
  }

  setEnabled(slot: number, enabled: boolean): GatewayPhoneView {
    this.requireRow(assertGatewaySlot(slot));
    this.db
      .prepare("UPDATE gateway_phones SET enabled = ?, updated_at = ? WHERE slot = ?")
      .run(enabled ? 1 : 0, this.now().toISOString(), slot);
    return this.present(this.requireRow(slot));
  }

  provision(input: {
    slot: number;
    transport?: string;
    host: string;
    port: number;
    httpsPort?: number;
    ttlMs?: number;
  }): ProvisionTicket {
    const slot = assertGatewaySlot(input.slot);
    const row = this.requireRow(slot);
    if (!row.enabled) throw new GatewayPhoneError(`Line ${slot} is disabled.`, 409);
    const transport = input.transport ? assertTransport(input.transport) : assertTransport(row.transport);
    const host = assertPublicHost(input.host);
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
      throw new GatewayPhoneError("That SIP port cannot be used.");
    }
    const token = randomBytes(24).toString("base64url");
    const now = this.now();
    const ttl = Math.min(Math.max(input.ttlMs ?? 30 * 60 * 1000, 60_000), 24 * 60 * 60 * 1000);
    const expires = new Date(now.getTime() + ttl).toISOString();
    this.db
      .prepare(
        `UPDATE gateway_phones
         SET transport = ?, token_hash = ?, token_expires_at = ?, updated_at = ?
         WHERE slot = ?`,
      )
      .run(transport, hashToken(token), expires, now.toISOString(), slot);
    const uri = buildProvisionUri({
      host,
      port: input.port,
      username: row.username,
      transport,
      token,
      httpsPort: input.httpsPort,
    });
    return {
      slot,
      username: row.username,
      transport,
      host,
      port: input.port,
      httpsPort: input.httpsPort,
      expiresAt: expires,
      token,
      uri,
      qrPayload: uri,
    };
  }

  private findByToken(raw: string): PhoneRow | undefined {
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(raw)) return undefined;
    const hashed = hashToken(raw);
    const rows = this.db.prepare("SELECT * FROM gateway_phones WHERE token_hash IS NOT NULL").all() as PhoneRow[];
    const row = rows.find((item) => item.token_hash && hashesMatch(item.token_hash, hashed));
    if (!row || !row.enabled || !row.token_expires_at || row.token_expires_at < this.now().toISOString()) return undefined;
    return row;
  }

  redeem(token: string, host: string, port: number, simNumber = "", tlsVerify = false): RedeemedLine {
    const raw = token.trim();
    const row = this.findByToken(raw);
    if (!row) throw new GatewayPhoneError("That provisioning link is not valid.");
    const activated = row.activated_at ?? this.now().toISOString();
    const stamp = this.now().toISOString();
    this.db
      .prepare("UPDATE gateway_phones SET token_hash = NULL, token_expires_at = NULL, activated_at = ?, updated_at = ? WHERE slot = ?")
      .run(activated, stamp, row.slot);
    this.db
      .prepare("UPDATE gateway_invites SET consumed_at = ? WHERE slot = ? AND provision_token = ? AND consumed_at IS NULL")
      .run(stamp, row.slot, raw);
    return {
      username: row.username,
      password: row.password,
      host: assertPublicHost(host),
      port,
      transport: assertTransport(row.transport),
      slot: row.slot,
      lineLabel: `Line ${row.slot}`,
      simNumber,
      tlsVerify,
    };
  }

  /** WhatsApp link. Reusable until it expires, is revoked, or the app finishes setup. */
  createInvite(input: {
    slot: number;
    host: string;
    port: number;
    httpsPort?: number;
    ttlMs?: number;
  }): { slot: number; username: string; token: string; path: string; expiresAt: string } {
    const slot = assertGatewaySlot(input.slot);
    const row = this.requireRow(slot);
    if (!row.enabled) throw new GatewayPhoneError(`Line ${slot} is disabled.`, 409);
    const ttl = Math.min(Math.max(input.ttlMs ?? 24 * 60 * 60 * 1000, 60_000), 7 * 24 * 60 * 60 * 1000);
    const ticket = this.provision({ ...input, ttlMs: ttl });
    const now = this.now().toISOString();
    this.db.prepare("UPDATE gateway_invites SET revoked_at = ? WHERE slot = ? AND revoked_at IS NULL").run(now, slot);
    const token = randomBytes(24).toString("base64url");
    this.db
      .prepare(
        `INSERT INTO gateway_invites (slot, token_hash, provision_token, provision_uri, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(slot, hashToken(token), ticket.token, ticket.uri, ticket.expiresAt, now);
    return { slot, username: row.username, token, path: `/g/${token}`, expiresAt: ticket.expiresAt };
  }

  revokeInvite(slot: number): { revoked: boolean } {
    const target = assertGatewaySlot(slot);
    this.requireRow(target);
    const now = this.now().toISOString();
    const result = this.db
      .prepare("UPDATE gateway_invites SET revoked_at = ? WHERE slot = ? AND revoked_at IS NULL AND consumed_at IS NULL")
      .run(now, target);
    this.db.prepare("UPDATE gateway_phones SET token_hash = NULL, token_expires_at = NULL, updated_at = ? WHERE slot = ?").run(now, target);
    return { revoked: result.changes > 0 };
  }

  invitePage(token: string): InvitePage {
    const raw = token.trim();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(raw)) return { status: "missing" };
    const invite = this.db.prepare("SELECT * FROM gateway_invites WHERE token_hash = ?").get(hashToken(raw)) as InviteRow | undefined;
    if (!invite) return { status: "missing" };
    if (invite.revoked_at) return { status: "revoked", slot: invite.slot };
    if (invite.expires_at < this.now().toISOString()) return { status: "expired", slot: invite.slot };
    const phone = this.row(invite.slot);
    const live =
      phone &&
      phone.enabled &&
      !invite.consumed_at &&
      phone.token_hash &&
      hashesMatch(phone.token_hash, hashToken(invite.provision_token));
    if (!live) return { status: "used", slot: invite.slot, username: phone?.username };
    return {
      status: "ready",
      slot: invite.slot,
      username: phone.username,
      provisionUri: invite.provision_uri,
      expiresAt: invite.expires_at,
    };
  }

  remove(slot: number): void {
    const target = assertGatewaySlot(slot);
    const result = this.db.prepare("DELETE FROM gateway_phones WHERE slot = ?").run(target);
    if (result.changes === 0) throw new GatewayPhoneError(`Line ${target} has no gateway phone.`, 404);
    this.db.prepare("UPDATE gateway_invites SET revoked_at = ? WHERE slot = ? AND revoked_at IS NULL").run(this.now().toISOString(), target);
  }

  private rows(): PhoneRow[] {
    return this.db.prepare("SELECT * FROM gateway_phones ORDER BY slot").all() as PhoneRow[];
  }

  private row(slot: number): PhoneRow | undefined {
    return this.db.prepare("SELECT * FROM gateway_phones WHERE slot = ?").get(slot) as PhoneRow | undefined;
  }

  private requireRow(slot: number): PhoneRow {
    const row = this.row(slot);
    if (!row) throw new GatewayPhoneError(`Line ${slot} has no gateway phone.`, 404);
    return row;
  }

  private present(row: PhoneRow, contact?: GatewayContact): GatewayPhoneView {
    const registered = Boolean(row.enabled) && contact?.registered === true;
    return {
      slot: row.slot,
      username: row.username,
      transport: assertTransport(row.transport),
      enabled: Boolean(row.enabled),
      activated: Boolean(row.activated_at),
      passwordSet: Boolean(row.password),
      tokenExpiresAt: row.token_expires_at,
      registration: registered ? "registered" : "unregistered",
      address: registered ? contact?.address ?? row.last_address : null,
      lastSeen: row.last_seen_at,
    };
  }
}

export function sqliteClient(db: AppDb): Database.Database {
  const client = (db as AppDb & { $client?: Database.Database }).$client;
  if (!client) throw new Error("SQLite client is not available.");
  return client;
}

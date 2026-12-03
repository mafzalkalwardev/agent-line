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
  activated: boolean;
  passwordSet: boolean;
  tokenExpiresAt: string | null;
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

export function gatewayUsername(slot: number): string {
  return `gw${String(slot).padStart(2, "0")}`;
}

export function assertGatewaySlot(slot: number): number {
  if (!Number.isInteger(slot) || slot < 1 || slot > 10) {
    throw new Error("Choose a line from 1 to 10.");
  }
  return slot;
}

export function assertTransport(value: string): GatewayTransport {
  const transport = value.trim().toLowerCase();
  if (!TRANSPORTS.has(transport as GatewayTransport)) {
    throw new Error("Transport must be udp, tcp, or tls.");
  }
  return transport as GatewayTransport;
}

export function assertPublicHost(host: string): string {
  const name = host.trim();
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(name) || name.includes("..")) {
    throw new Error("That server address cannot be used.");
  }
  return name;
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
dtmf_mode=rfc4733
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
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  list(): GatewayPhoneView[] {
    const rows = this.db.prepare("SELECT slot, username, transport, token_expires_at, activated_at, password FROM gateway_phones ORDER BY slot").all() as PhoneRow[];
    return rows.map((row) => ({
      slot: row.slot,
      username: row.username,
      transport: assertTransport(row.transport),
      activated: Boolean(row.activated_at),
      passwordSet: Boolean(row.password),
      tokenExpiresAt: row.token_expires_at,
    }));
  }

  activeSlots(): number[] {
    const rows = this.db.prepare("SELECT slot FROM gateway_phones WHERE activated_at IS NOT NULL ORDER BY slot").all() as { slot: number }[];
    return rows.map((row) => row.slot);
  }

  accounts(): GatewayPhoneAccount[] {
    const rows = this.db.prepare("SELECT slot, username, password, transport FROM gateway_phones ORDER BY slot").all() as PhoneRow[];
    return rows.map((row) => ({
      slot: row.slot,
      username: row.username,
      password: row.password,
      transport: assertTransport(row.transport),
    }));
  }

  issue(input: {
    slot: number;
    transport: string;
    host: string;
    port: number;
    httpsPort?: number;
    ttlMs?: number;
    rotatePassword?: boolean;
  }): ProvisionTicket {
    const slot = assertGatewaySlot(input.slot);
    const transport = assertTransport(input.transport);
    const host = assertPublicHost(input.host);
    if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
      throw new Error("That SIP port cannot be used.");
    }
    const username = gatewayUsername(slot);
    const existing = this.db.prepare("SELECT password FROM gateway_phones WHERE slot = ?").get(slot) as { password: string } | undefined;
    const password = !existing || input.rotatePassword ? sipPassword() : existing.password;
    const token = randomBytes(24).toString("base64url");
    const now = this.now();
    const ttl = Math.min(Math.max(input.ttlMs ?? 30 * 60 * 1000, 60_000), 24 * 60 * 60 * 1000);
    const expires = new Date(now.getTime() + ttl).toISOString();
    const stamp = now.toISOString();
    this.db
      .prepare(
        `INSERT INTO gateway_phones (slot, username, password, transport, token_hash, token_expires_at, activated_at, created_at, updated_at)
         VALUES (@slot, @username, @password, @transport, @token_hash, @token_expires_at, NULL, @created_at, @updated_at)
         ON CONFLICT(slot) DO UPDATE SET
           username = excluded.username,
           password = excluded.password,
           transport = excluded.transport,
           token_hash = excluded.token_hash,
           token_expires_at = excluded.token_expires_at,
           updated_at = excluded.updated_at`,
      )
      .run({
        slot,
        username,
        password,
        transport,
        token_hash: hashToken(token),
        token_expires_at: expires,
        created_at: stamp,
        updated_at: stamp,
      });
    const uri = buildProvisionUri({ host, port: input.port, username, transport, token, httpsPort: input.httpsPort });
    return { slot, username, transport, host, port: input.port, httpsPort: input.httpsPort, expiresAt: expires, token, uri, qrPayload: uri };
  }

  redeem(token: string, host: string, port: number, simNumber = "", tlsVerify = false): RedeemedLine {
    const raw = token.trim();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(raw)) throw new Error("That provisioning link is not valid.");
    const hashed = hashToken(raw);
    const rows = this.db.prepare("SELECT * FROM gateway_phones WHERE token_hash IS NOT NULL").all() as PhoneRow[];
    const row = rows.find((item) => item.token_hash && hashesMatch(item.token_hash, hashed));
    if (!row || !row.token_expires_at || row.token_expires_at < this.now().toISOString()) {
      throw new Error("That provisioning link is not valid.");
    }
    const activated = row.activated_at ?? this.now().toISOString();
    this.db
      .prepare("UPDATE gateway_phones SET token_hash = NULL, token_expires_at = NULL, activated_at = ?, updated_at = ? WHERE slot = ?")
      .run(activated, this.now().toISOString(), row.slot);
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

  remove(slot: number): void {
    this.db.prepare("DELETE FROM gateway_phones WHERE slot = ?").run(assertGatewaySlot(slot));
  }
}

export function sqliteClient(db: AppDb): Database.Database {
  const client = (db as AppDb & { $client?: Database.Database }).$client;
  if (!client) throw new Error("SQLite client is not available.");
  return client;
}

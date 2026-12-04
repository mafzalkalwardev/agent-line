import fs from "node:fs";
import path from "node:path";

export interface AgentEndpoint {
  sipUsername: string;
  sipPassword: string;
}

export interface GatewayEndpoint {
  host: string;
  port: string;
  username: string;
  password: string;
}

export function renderAgent(agent: AgentEndpoint): string {
  const name = agent.sipUsername;
  return `[${name}]
type=endpoint
context=from-agent
disallow=all
allow=ulaw,alaw
auth=${name}
aors=${name}
webrtc=yes
dtls_auto_generate_cert=yes
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
ice_support=yes
media_use_received_transport=yes
device_state_busy_at=1

[${name}]
type=auth
auth_type=userpass
username=${name}
password=${agent.sipPassword}

[${name}]
type=aor
max_contacts=1
remove_existing=yes
`;
}

export function renderGateway(gateway: GatewayEndpoint): string {
  if (!gateway.host) return "; gateway not configured\n";
  return `; Caller ID is the selected SIM, set on the outbound channel. Do not put a fixed number here.
[gateway]
type=endpoint
context=from-gateway
disallow=all
allow=ulaw,alaw
outbound_auth=gateway-auth
aors=gateway-aor
from_user=${gateway.username}
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes

[gateway-auth]
type=auth
auth_type=userpass
username=${gateway.username}
password=${gateway.password}

[gateway-aor]
type=aor
contact=sip:${gateway.host}:${gateway.port || "5060"}
qualify_frequency=30

[gateway-identify]
type=identify
endpoint=gateway
match=${gateway.host}
`;
}

export function renderInfinix(password: string): string {
  if (!password) return "; infinix phone not configured\n";
  if (/[\r\n;#\s]/.test(password)) return "; infinix password rejected\n";
  return `; The Infinix registers here. SIM 1 is Android slot 0, SIM 2 is Android slot 1.
[infinix]
type=endpoint
transport=transport-udp
context=from-infinix
aors=infinix
auth=infinix-auth
identify_by=username
disallow=all
allow=ulaw,alaw
dtmf_mode=rfc4733
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
media_use_received_transport=yes
trust_id_inbound=yes
; The phone can only reach the laptop, not this host. Oracle drops the public UDP path.
media_address=192.168.1.3
rtp_keepalive=1
rtp_timeout=0
timers=no

[infinix-auth]
type=auth
auth_type=userpass
username=infinix
password=${password}

[infinix]
type=aor
max_contacts=1
remove_existing=yes
default_expiration=300
minimum_expiration=60
maximum_expiration=3600
`;
}

export interface SimRoute {
  slot: number;
  sipUsername: string;
  dids: string[];
}

export function renderSimRoutes(routes: SimRoute[]): string {
  const owners = routes
    .filter((route) => /^[a-z0-9]+$/.test(route.sipUsername))
    .map((route) => {
      const exten = String(route.slot).padStart(2, "0");
      return `exten => ${exten},1,Dial(PJSIP/${route.sipUsername},25)
 same => n,Queue(brand,r,,,300)
 same => n,Hangup()`;
    });
  const dids = routes.flatMap((route) =>
    route.dids
      .filter((did) => /^\d{6,15}$/.test(did))
      .map((did) => `exten => ${did},1,Goto(sim-owner,${String(route.slot).padStart(2, "0")},1)`),
  );
  return `[sim-owner]
${owners.join("\n") || "exten => s,1,Queue(brand,r,,,300)"}

[gateway-did]
${dids.join("\n") || "exten => s,1,Queue(brand,r,,,300)"}
`;
}

/** Directory that holds `asterisk/generated`. Tests set `AGENT_LINE_ASTERISK_ROOT` so they do not overwrite a live PBX. */
export function asteriskConfigRoot(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  const override = env.AGENT_LINE_ASTERISK_ROOT?.trim();
  return override || cwd;
}

function writeIfChanged(file: string, body: string): boolean {
  try {
    if (fs.readFileSync(file, "utf8") === body) return false;
  } catch {
    // The file is not there yet.
  }
  fs.writeFileSync(file, body);
  return true;
}

/** Writes generated Asterisk files. Returns true only when the bytes on disk changed. */
export function writeAsteriskGenerated(
  root: string,
  agents: AgentEndpoint[],
  gateway: GatewayEndpoint,
  routes: SimRoute[] = [],
  infinixPassword = "",
  gatewayPhones = "",
  outboundSlots = "",
  recordingNotice = " same => n,NoOp(recording notice skipped)\n",
): boolean {
  const dir = path.join(root, "asterisk", "generated");
  fs.mkdirSync(dir, { recursive: true });
  const agentBody = agents.map((agent) => renderAgent(agent)).join("\n") || "; no agents\n";
  const gatewayBody = `${renderGateway(gateway)}\n${renderInfinix(infinixPassword)}\n${gatewayPhones}`;
  const routesBody = renderSimRoutes(routes);
  const slotBody = outboundSlots || "; no outbound SIM overrides\n";
  const agentsChanged = writeIfChanged(path.join(dir, "pjsip_agents.conf"), agentBody);
  const gatewayChanged = writeIfChanged(path.join(dir, "pjsip_gateway.conf"), gatewayBody);
  const routesChanged = writeIfChanged(path.join(dir, "sim_routes.conf"), routesBody);
  const slotsChanged = writeIfChanged(path.join(dir, "gw_outbound_slot.conf"), slotBody);
  const noticeChanged = writeIfChanged(path.join(dir, "recording_notice.conf"), recordingNotice);
  return agentsChanged || gatewayChanged || routesChanged || slotsChanged || noticeChanged;
}

/**
 * Dialplan fragment. Playback runs only when the disclaimer is on; a missing sound file is skipped.
 * STAT(f,...) returns "0" (not an empty string) for a missing file, so the three checks are summed.
 */
export function renderRecordingNotice(enabled: boolean): string {
  if (!enabled) return " same => n,NoOp(recording notice off)\n";
  return ` same => n,GotoIf($[\${STAT(f,/usr/share/asterisk/sounds/custom/call-recording-notice.wav)} + \${STAT(f,/var/lib/asterisk/sounds/custom/call-recording-notice.wav)} + \${STAT(f,/var/lib/asterisk/sounds/en/custom/call-recording-notice.wav)} = 0]?agentline-notice-skip)
 same => n,Playback(custom/call-recording-notice)
 same => n(agentline-notice-skip),NoOp(recording notice file missing)
`;
}

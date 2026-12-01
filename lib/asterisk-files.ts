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
transport=transport-wss
disallow=all
allow=opus,ulaw,alaw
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

export function writeAsteriskGenerated(
  root: string,
  agents: AgentEndpoint[],
  gateway: GatewayEndpoint,
  routes: SimRoute[] = [],
): void {
  const dir = path.join(root, "asterisk", "generated");
  fs.mkdirSync(dir, { recursive: true });
  const agentBody = agents.map((agent) => renderAgent(agent)).join("\n") || "; no agents\n";
  fs.writeFileSync(path.join(dir, "pjsip_agents.conf"), agentBody);
  fs.writeFileSync(path.join(dir, "pjsip_gateway.conf"), renderGateway(gateway));
  fs.writeFileSync(path.join(dir, "sim_routes.conf"), renderSimRoutes(routes));
}

export type SetupTab = "android" | "gateway";

export type GuideStep = {
  id: string;
  title: string;
  summary: string;
  do: string;
  values: string[];
  success: string;
  copies?: { label: string; text: string }[];
  source: string;
};

export type TroubleshootingRow = {
  symptom: string;
  likely: string;
  fix: string;
  source: string;
};

export const ANDROID_REQUIREMENTS = [
  "A phone with one or two active SIM cards on a Pakistani mobile network.",
  "The phone and the office laptop on the same trusted Wi‑Fi (the relay scripts expect a `192.168.1.x` LAN).",
  "A laptop that can run Python 3, OpenSSH, and (for the stock provision path) USB debugging with `adb`.",
  "Agent Line portal and Asterisk running on your VPS; the phone reaches Asterisk through the office laptop relay, not directly over the public internet.",
  "Server environment: `INFINIX_SIP_PASSWORD` set on the VPS (SIP username is always `infinix`). Never put this password in the portal UI or in git.",
  "A phone app that registers as SIP user `infinix` and, on outbound calls, accepts the `X-VSA-Dial` and `X-VSA-SIMSLOT` headers Asterisk sends (see `asterisk/conf/extensions.conf`). The repo’s laptop script provisions Voice SIP Agent; if you use a different app, confirm those behaviors with your vendor.",
];

export const GATEWAY_REQUIREMENTS = [
  "A multi‑SIM GSM gateway (or similar) that speaks SIP to Asterisk as one IP‑based peer on your office LAN.",
  "Asterisk must be able to open SIP/RTP to the gateway’s LAN address. A cloud VPS cannot dial a private `192.168.x.x` box unless you add a VPN or run Asterisk on the same LAN (`docs/GSM_GATEWAY_QUICKSTART.md`).",
  "Gateway manual: SIP port, username/password, codec (G.711), and the exact dial prefix each SIM needs before the national number.",
  "Docker/host firewall allowing UDP `5060` and RTP `10000–10100` between gateway and Asterisk (`docs/RUNBOOK.md`, `docker-compose.yml`).",
  "Admin access to Agent Line to save gateway host, port, username, and password on the Connection page (stored in `data/gateway.env`, not in SQLite).",
];

export const ANDROID_STEPS: GuideStep[] = [
  {
    id: "hw",
    title: "Install SIMs and note which slot is which",
    summary: "Desk line 1 maps to the phone’s first SIM slot (Android slot 0).",
    do: "Insert working SIMs. Write down each number in Pakistani mobile form (e.g. 03xx…). Decide which SIM is your primary outbound line.",
    values: [
      "Desk slot 01 → Android SIM slot 0",
      "Desk slot 02 → Android SIM slot 1",
      "Up to 10 desk slots are supported in software; a single dual‑SIM phone only fills slots 1–2.",
    ],
    success: "You know which physical SIM belongs to Line 1 and Line 2.",
    source: "asterisk/conf/extensions.conf (`infinix-out`, `from-infinix`); asterisk/sip-bridge/laptop-client.py (`default-sim`)",
  },
  {
    id: "wifi",
    title: "Put the phone and laptop on the same office Wi‑Fi",
    summary: "Media and SIP between the phone and laptop stay on the LAN.",
    do: "Connect the Android phone and the Windows laptop to the same shop Wi‑Fi. The laptop will advertise its LAN address to the phone for RTP.",
    values: [
      "Relay scripts assume the laptop can reach the phone on `192.168.1.x`",
      "Windows firewall must allow inbound UDP `5060` and `10000–10100` from that subnet (the bridge opens rules automatically when elevated)",
    ],
    success: "Laptop `sip-bridge.py` prints `laptop address 192.168.1.x` (not an error about the wrong subnet).",
    source: "asterisk/sip-bridge/laptop-client.py (`lan_ip`, `open_windows_firewall`); MEMORY.md",
  },
  {
    id: "server-infinix",
    title: "Configure the Infinix SIP account on the VPS",
    summary: "Asterisk exposes endpoint `infinix`; password lives only in the environment.",
    do: "On the VPS, set `INFINIX_SIP_PASSWORD` to a long random value in the portal’s environment file, then reload Asterisk/PJSIP so generated `pjsip_gateway.conf` includes the `[infinix]` endpoint.",
    values: [
      "SIP username: infinix",
      "SIP password: (your INFINIX_SIP_PASSWORD value — do not paste into chat)",
      "PJSIP user `infinix` is regenerated from env via lib/asterisk-files.ts",
    ],
    success: "Admin → Connection shows “Account configured on server” for Infinix phone.",
    source: "lib/runtime.ts (`gatewayStatus`, `syncAsteriskFiles`); components/admin/connection-page.tsx",
  },
  {
    id: "asterisk-relay",
    title: "Run the VPS SIP relay for UDP",
    summary: "Oracle/cloud blocks inbound UDP; the laptop tunnels SIP/RTP over SSH.",
    do: "Ensure the VPS `sip-bridge` service is running (listens on `127.0.0.1:17950` and relays to local Asterisk UDP). Do not restart it during an active call unless the bridge died.",
    values: [
      "VPS: `asterisk/sip-bridge/server.py` → deployed as systemd unit `sip-bridge`",
      "Laptop SSH: user `siprelay@<your-vps-host>`, local forward `127.0.0.1:17950`",
    ],
    success: "After the laptop bridge connects, VPS logs show framed SIP/RTP traffic (ops: `journalctl -u sip-bridge`).",
    source: "asterisk/sip-bridge/server.py; docs/CODEX_HANDOFF.md",
  },
  {
    id: "connection-ui",
    title: "Select Infinix on the Connection page",
    summary: "Tells the portal to route outbound calls through the Infinix dialplan.",
    do: "Sign in as admin → Connection → choose Infinix phone → Save connection. This sets trunk mode to `infinix` in SQLite settings.",
    values: ["Trunk mode: infinix", "Gateway fields are ignored while Infinix is selected"],
    success: "Overview shows trunk “Infinix phone ready” (not “Infinix not configured”).",
    copies: [{ label: "Open Connection", text: "/admin/connection" }],
    source: "components/admin/connection-page.tsx; lib/runtime.ts (`saveTrunkMode`); lib/outbound.ts",
  },
  {
    id: "sim-lines",
    title: "Enter SIM numbers, primary line, and prefixes",
    summary: "Stored as `+92…`; outbound uses desk slot in the dial string.",
    do: "Admin → SIM lines. For each active slot, enter the customer‑facing mobile number (03… or +92…). Mark exactly one line Primary. Dial prefix can stay empty for Infinix unless you add a future gateway SIM on the same slot.",
    values: [
      "Numbers normalized to E.164 `+923xxxxxxxxx` on save",
      "Primary line is chosen first for outbound hunt (lib/sim-hunt.ts)",
    ],
    success: "SIM lines page shows Free/Ringing/On call states once the board is live.",
    copies: [{ label: "Open SIM lines", text: "/admin/sim-lines" }],
    source: "components/admin/sim-lines-page.tsx; lib/runtime.ts (`saveSims`); lib/numbers.ts",
  },
  {
    id: "agents",
    title: "Create an agent and assign a line",
    summary: "Each agent registers a browser phone to Asterisk separately from the Android trunk.",
    do: "Admin → Agents → Add agent. Assign a configured SIM line. Give the agent their login; they use a Chromium browser on the desk.",
    values: [
      "Agent SIP credentials: generated in SQLite (not the Infinix password)",
      "Assignment triggers PJSIP endpoint regen (lib/runtime.ts `assignSim`)",
    ],
    success: "Agent appears on SIM lines with their name; agent can sign in to the desk.",
    copies: [{ label: "Open Agents", text: "/admin/agents" }],
    source: "components/admin/agents-page.tsx; docs/ARCHITECTURE.md",
  },
  {
    id: "laptop-bridge",
    title: "Start the laptop SIP bridge",
    summary: "Carries the phone’s SIP/RTP to the VPS through SSH.",
    do: "On the laptop, download the bridge script from your portal, set `SIP_PASSWORD` to the same value as `INFINIX_SIP_PASSWORD`, and run with your `siprelay` SSH key. Leave the window open.",
    values: [
      "Download URL pattern: https://<your-portal-host>/phone/sip-bridge.py",
      "Env: SIP_PASSWORD=<INFINIX_SIP_PASSWORD>",
      "Command: python sip-bridge.py --key siprelay.key",
    ],
    success:
      "Console shows `bridge build 2026-12-02-hold5` (or newer), `connected to the desk`, and provision status lines from the phone app.",
    copies: [
      {
        label: "PowerShell download (replace host)",
        text: 'Invoke-WebRequest -Uri "https://YOUR_PORTAL_HOST/phone/sip-bridge.py" -OutFile sip-bridge.py',
      },
      {
        label: "Run bridge (replace password)",
        text: '$env:SIP_PASSWORD = "<INFINIX_SIP_PASSWORD>"\npython sip-bridge.py --key siprelay.key',
      },
    ],
    source: "asterisk/sip-bridge/laptop-client.py; docs/LAPTOP_ACCEPTANCE.md",
  },
  {
    id: "phone-app",
    title: "Configure your phone SIP app",
    summary: "Stock path: Voice SIP Agent provisioned by the laptop script.",
    do: "If you use Voice SIP Agent, the bridge can push SIP server = laptop LAN IP, user `infinix`, Direct telephony (`audio_method` 2), earpiece unmute, and takeover on. For any other app, manually set SIP registrar to the laptop address on UDP 5060 with user `infinix` and your password, and confirm the app honors GSM audio capture and the VSA headers on outbound.",
    values: [
      "SIP domain/host in provision: laptop LAN IP (not the VPS public IP)",
      "SIP user: infinix",
      "Transport: UDP port 5060",
    ],
    success: "Phone shows SIP registered; VPS `pjsip show contacts` lists `infinix` (ops command on server).",
    copies: [
      {
        label: "ADB audio fix (Voice SIP Agent only)",
        text: "adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op provision --ei audio_method 2",
      },
    ],
    source: "asterisk/sip-bridge/laptop-client.py (`adb_quote`); docs/LAPTOP_ACCEPTANCE.md",
  },
  {
    id: "browser-cert",
    title: "Accept the WebRTC certificate for agents",
    summary: "Browsers must trust Asterisk WSS before the desk registers.",
    do: "On each agent PC, open `https://<ASTERISK_EXTERNAL_IP>:8089/httpstatus` once and accept the certificate warning.",
    values: ["Typical ports: WSS 8089, AMI 5038, SIP UDP 5060"],
    success: "Agent desk loads without “PBX offline” once AMI is up.",
    source: "docs/RUNBOOK.md",
  },
  {
    id: "test-call",
    title: "Place a test call from the desk (you, not automation)",
    summary: "Confirm outbound, audio, and hang up.",
    do: "Sign in as the agent, dial an approved test mobile (10‑digit Pakistani format, e.g. 03xx…), answer on the test handset, stay connected at least 60 seconds, then press Hang up on the desk. Confirm the line returns to Free.",
    values: [
      "Use a number you are allowed to test — do not call customers during setup",
      "If RTP stalls around ~160 packets, fix phone audio settings before retrying (docs/CALL_RELIABILITY_PLAN.md)",
    ],
    success: "Call history shows Ended; SIM line idle; no active channels on Asterisk after hang up.",
    source: "docs/LAPTOP_ACCEPTANCE.md; lib/runtime.ts (`placeCall`, `updateCall`)",
  },
];

export const GATEWAY_STEPS: GuideStep[] = [
  {
    id: "hw-gw",
    title: "Install SIMs in the gateway",
    summary: "Physical radios must match the numbers you will type into Agent Line.",
    do: "Insert and activate each SIM. Record the customer‑facing number for each port/modem.",
    values: ["One gateway SIP peer can front multiple SIMs; per‑SIM choice is via dial prefix"],
    success: "Each live SIM can place a normal mobile call from the gateway’s own test tool (per vendor manual).",
    source: "docs/GSM_GATEWAY_QUICKSTART.md",
  },
  {
    id: "lan-gw",
    title: "Place the gateway on the office LAN",
    summary: "Asterisk must reach the gateway’s private IP.",
    do: "Give the gateway a static LAN IP. Point its SIP settings at the Asterisk host that can actually route to that IP (same LAN or VPN).",
    values: [
      "Example host field in Connection UI: 192.168.1.20",
      "VPS-only Asterisk cannot reach 192.168.x.x without VPN (GSM_GATEWAY_QUICKSTART)",
    ],
    success: "Ping or vendor status page shows gateway online on the LAN.",
    source: "docs/GSM_GATEWAY_QUICKSTART.md; docs/RUNBOOK.md",
  },
  {
    id: "gw-device",
    title: "Configure SIP on the gateway device",
    summary: "Match what Asterisk expects for peer `gateway`.",
    do: "In the gateway web UI, set SIP server to your Asterisk LAN IP, port 5060 (or your value), username and password that you will also enter in Agent Line. Enable G.711 (PCMU/PCMA).",
    values: [
      "Asterisk endpoint name: gateway (generated PJSIP peer)",
      "Do not expose unauthenticated SIP/RTP to the public internet",
    ],
    success: "Gateway shows registered or “peer reachable” toward Asterisk (vendor wording).",
    source: "lib/asterisk-files.ts (`renderGateway`); docs/GSM_GATEWAY_QUICKSTART.md",
  },
  {
    id: "docker-ports",
    title: "Open firewall and Docker ports on the Asterisk host",
    summary: "SIP and RTP must flow both ways.",
    do: "On the Asterisk machine, publish UDP 5060 and 10000–10100 (see compose file). Allow the same ports from the gateway IP on the host firewall.",
    values: ["docker-compose.yml: 5060/udp, 10000-10100/udp"],
    success: "Ops can run `pjsip show endpoint gateway` and see Qualify OK / contact reachable.",
    copies: [{ label: "Asterisk CLI check", text: "pjsip show endpoint gateway" }],
    source: "docker-compose.yml; docs/GSM_GATEWAY_QUICKSTART.md",
  },
  {
    id: "connection-gw",
    title: "Save gateway settings in the portal",
    summary: "Writes `data/gateway.env` and regenerates PJSIP.",
    do: "Admin → Connection → select GSM gateway. Enter host, SIP port (default 5060), username, password → Save connection.",
    values: [
      "Password is never shown again after save",
      "Empty password field keeps the previous password",
    ],
    success: "Connection page shows password status Configured; Overview shows gateway host.",
    copies: [{ label: "Open Connection", text: "/admin/connection" }],
    source: "lib/runtime.ts (`saveGateway`); components/admin/connection-page.tsx",
  },
  {
    id: "trunk-gw",
    title: "Switch trunk mode to GSM gateway",
    summary: "Outbound dial string uses PJSIP/@gateway.",
    do: "On Connection, ensure GSM gateway is selected and saved. The portal blocks this mode until host, username, and password are all set.",
    values: ["Outbound target pattern: PJSIP/<dialPrefix><national>@gateway"],
    success: "health/trunk shows gateway mode; placing a call no longer returns `gateway_not_configured`.",
    source: "lib/runtime.ts (`saveTrunkMode`); lib/outbound.ts",
  },
  {
    id: "sim-prefix",
    title: "SIM lines: numbers and dial prefixes",
    summary: "Prefix tells the box which modem to use.",
    do: "Admin → SIM lines. Enter each `+92` number. Set Dial prefix to the exact string from the gateway manual (including any `#` or `*` terminator if required). Mark one Primary.",
    values: [
      "Agent Line sends: dialPrefix + national number (leading 0 style from lib/numbers.ts)",
      "Inbound DIDs: digits from each SIM route to the assigned agent (sim_routes.conf)",
    ],
    success: "A test outbound call uses the expected SIM as caller ID.",
    copies: [{ label: "Open SIM lines", text: "/admin/sim-lines" }],
    source: "docs/GSM_GATEWAY_QUICKSTART.md; lib/outbound.ts; lib/asterisk-files.ts",
  },
  {
    id: "agents-gw",
    title: "Assign agents to lines",
    summary: "Inbound DID routing needs an owner per configured SIM.",
    do: "Admin → Agents: assign each active SIM to one agent. Saving SIM lines regenerates `sim_routes.conf` so inbound calls to that number ring that agent’s queue.",
    values: ["Queue name: brand, strategy ringall (docs/ARCHITECTURE.md)"],
    success: "Inbound test call to a SIM shows Incoming on the assigned agent desk.",
    copies: [{ label: "Open Agents", text: "/admin/agents" }],
    source: "lib/runtime.ts (`syncAsteriskFiles`); docs/ARCHITECTURE.md",
  },
  {
    id: "test-gw",
    title: "Test one SIM, then the rest",
    summary: "Commission safely before customer traffic.",
    do: "With one SIM and one agent, place an outbound test call, verify caller ID, hang up from the desk. Then test each dial prefix and an inbound call per SIM.",
    values: ["Confirm two‑way audio before enabling all ten SIMs"],
    success: "Call history and SIM board return to idle; channels clear on Asterisk.",
    source: "docs/GSM_GATEWAY_QUICKSTART.md",
  },
];

export const ANDROID_TROUBLESHOOTING: TroubleshootingRow[] = [
  {
    symptom: "Connection says Infinix not configured",
    likely: "`INFINIX_SIP_PASSWORD` missing on the VPS.",
    fix: "Set the env var on the server, restart the portal/Asterisk reload path, refresh Connection.",
    source: "lib/runtime.ts; connection-page.tsx",
  },
  {
    symptom: "Asterisk disconnected / PBX offline on desk",
    likely: "AMI down or portal cannot reach Asterisk (`ami: down` on event stream).",
    fix: "Check Asterisk and AMI on the VPS; confirm `AMI_SECRET` matches; reload portal.",
    source: "components/desk.tsx; lib/runtime.ts (`connectAmi`)",
  },
  {
    symptom: "Call button stays disabled",
    likely: "Live updates reconnecting, board not loaded, line busy, or PBX down.",
    fix: "Read the banner on the agent desk; wait for stream live and `pbx: up`; finish open calls.",
    source: "components/desk.tsx; components/connection-banner.tsx",
  },
  {
    symptom: "Dial fails immediately with phone not configured",
    likely: "Trunk is Infinix but env password unset.",
    fix: "Set `INFINIX_SIP_PASSWORD` and save Infinix on Connection.",
    source: "lib/runtime.ts (`placeCall`)",
  },
  {
    symptom: "No audio or call drops a few seconds after answer",
    likely: "Laptop bridge down, wrong RTP path, or phone cannot capture GSM audio.",
    fix: "Restart laptop `sip-bridge.py`; confirm firewall rules; for Voice SIP Agent use Direct telephony and unmute; see CALL_RELIABILITY_PLAN for handset limits.",
    source: "docs/CALL_RELIABILITY_PLAN.md; MEMORY.md",
  },
  {
    symptom: "Incoming call never appears",
    likely: "Phone not registered, wrong SIM slot mapping, or no agent assigned to that DID.",
    fix: "Confirm `infinix` contact on Asterisk; check slot headers; assign agent on SIM lines.",
    source: "asterisk/conf/extensions.conf; lib/runtime.ts",
  },
];

export const GATEWAY_TROUBLESHOOTING: TroubleshootingRow[] = [
  {
    symptom: "gateway_not_configured when saving trunk",
    likely: "Host, username, or password empty in Connection.",
    fix: "Fill all gateway fields and save before selecting GSM gateway mode.",
    source: "lib/runtime.ts (`saveTrunkMode`)",
  },
  {
    symptom: "Outbound never leaves Asterisk",
    likely: "VPS cannot reach private gateway IP or qualify fails.",
    fix: "Move Asterisk to the office LAN or add VPN; fix firewall; run `pjsip show endpoint gateway`.",
    source: "docs/GSM_GATEWAY_QUICKSTART.md",
  },
  {
    symptom: "Wrong SIM used or wrong caller ID",
    likely: "Dial prefix does not match vendor syntax.",
    fix: "Adjust prefix on SIM lines; test each prefix alone per quick start.",
    source: "docs/GSM_GATEWAY_QUICKSTART.md",
  },
  {
    symptom: "Inbound does not ring agent",
    likely: "DID not in `gateway-did` or no agent owns that SIM.",
    fix: "Save SIM number and assign agent; reload dialplan.",
    source: "lib/asterisk-files.ts (`renderSimRoutes`)",
  },
  {
    symptom: "Lines full / cannot dial",
    likely: "Every configured SIM busy on the live board.",
    fix: "Wait or hang up stale calls; admin can check call history.",
    source: "lib/outbound.ts; lib/sim-hunt.ts",
  },
];
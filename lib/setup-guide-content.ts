export type SetupTab = "android" | "gateway";

export type SetupDownloadRef = {
  fileId: string;
  label: string;
};

export type GuideStep = {
  id: string;
  title: string;
  summary: string;
  do: string;
  values: string[];
  success: string;
  copies?: { label: string; text: string }[];
  /** Shown before download buttons in this step. */
  requirements?: string[];
  downloads?: SetupDownloadRef[];
  section: "shop" | "tech";
};

/** Pinned Voice SIP Agent build; package must match laptop bridge ADB receiver. */
export const VOICE_SIP_AGENT_PACKAGE = "io.github.sparkcyf.voicesipagent";
export const VOICE_SIP_AGENT_VERSION = "0.4.3";
export const SHIZUKU_VERSION = "13.5.4";

export type FaqItem = {
  question: string;
  answer: string;
};

export type SetupTrack = {
  tab: SetupTab;
  pageTitle: string;
  pageDescription: string;
  beforeYouStart: string;
  shopRequirements: string[];
  techRequirements: string[];
  shopSteps: GuideStep[];
  techSteps: GuideStep[];
  faq: FaqItem[];
};

const androidTrack: SetupTrack = {
  tab: "android",
  pageTitle: "Setup guide",
  pageDescription:
    "Connect your shop Android phone to Agent Line. Your technician must finish the server and laptop link first. Then you can finish the steps below.",
  beforeYouStart:
    "Your technician must finish Technician setup before calls will work. Shop setup mixes the portal, the phone, and shop Wi-Fi. Progress is saved in this browser only.",
  shopRequirements: [
    "An Android phone with one or two working SIM cards.",
    "The phone and the office laptop on the same shop Wi-Fi.",
    "Admin login on this portal (on the phone’s browser too, for APK downloads).",
    "Enough free storage for two APK installs (about 15 MB total for our pinned builds).",
  ],
  techRequirements: [
    "The hosted Agent Line server (VPS) with Asterisk running.",
    "A long private password for the phone line on the server.",
    "The sip-bridge service running on the server.",
    "A Windows laptop on shop Wi-Fi with Python 3, free disk space, and the shop’s SSH relay key (never downloaded from the portal).",
    "NEEDS CONFIRMATION: how your shop receives siprelay.key (USB, password manager, or technician handoff).",
    "Optional: USB debugging + Google Android platform-tools (adb on PATH) for phone tuning — not bundled here (Apache 2.0).",
  ],
  techSteps: [
    {
      id: "tech-password",
      section: "tech",
      title: "Set the phone line password on the server",
      summary: "The server will not accept the phone until this is done.",
      do: "On the hosted server, set the environment variable for the Infinix phone password. Use a long random value. Do not put it in the portal or in chat.",
      values: ["Login name the phone will use: infinix", "Password: only on the server environment"],
      success: "In Connection, the Infinix card shows that the account is configured on the server.",
      copies: [
        {
          label: "Server environment line",
          text: "INFINIX_SIP_PASSWORD=YOUR_LONG_RANDOM_PASSWORD",
        },
      ],
    },
    {
      id: "tech-relay-server",
      section: "tech",
      title: "Keep the server relay running",
      summary: "The phone cannot talk to the server directly over the internet.",
      do: "Confirm the sip-bridge service on the server is running and left up during shop hours. Restart only when the technician says so.",
      values: ["Service name on the server: sip-bridge"],
      success: "Technician sees relay activity in server logs during a test.",
      copies: [
        { label: "Check relay service", text: "sudo systemctl status sip-bridge" },
        { label: "Follow relay logs", text: "sudo journalctl -u sip-bridge -f" },
      ],
    },
    {
      id: "tech-laptop-bridge",
      section: "tech",
      title: "Run the laptop link program",
      summary: "This connects shop Wi-Fi to the server.",
      do: "On the Windows laptop, sign in to this portal as admin. In this Setup guide, download the laptop link script and the Windows starter into one folder (for example C:\\AgentLine\\Link). Place siprelay.key in that same folder — your technician supplies the key; it is never in portal downloads. Install Python 3 from python.org if it is not already installed. Double-click start-laptop-link.bat or run python sip-bridge.py --key siprelay.key. Leave the window open.",
      values: [
        "Success text includes bridge build 2026-12-02-hold5 or newer, connected to the desk, and no ssh errors",
        "SIP password is the server phone-line password, not your portal login",
      ],
      success: "The window says connected to the desk. The phone can register.",
      requirements: [
        "Windows 10 or 11 on shop Wi-Fi (192.168.1.x address on the laptop today)",
        "Python 3 installed (python --version works in Command Prompt)",
        "siprelay.key in the same folder as sip-bridge.py",
      ],
      downloads: [
        { fileId: "laptop-link-py", label: "Laptop link (sip-bridge.py)" },
        { fileId: "laptop-link-bat", label: "Windows starter (double-click)" },
      ],
      copies: [
        {
          label: "Manual run (if you skip the .bat)",
          text: "cd C:\\AgentLine\\Link\nset SIP_PASSWORD=YOUR_PHONE_LINE_PASSWORD\npython sip-bridge.py --key siprelay.key",
        },
      ],
    },
    {
      id: "tech-firewall",
      section: "tech",
      title: "Allow voice traffic on the laptop",
      summary: "Windows may block calls if this is skipped.",
      do: "When the bridge program asks, approve the firewall prompt. The current tool opens UDP ports for voice on the laptop for phones on the same Wi-Fi.",
      values: [
        "Required today: shop Wi-Fi must give the laptop an address starting with 192.168.1",
        "If your shop router uses a different range, the bridge tool must be updated before calls will work",
      ],
      success: "No firewall error in the bridge window after you approve access.",
      copies: [
        {
          label: "Run bridge without auto-firewall (technician only)",
          text: "python sip-bridge.py --key siprelay.key --no-firewall",
        },
      ],
    },
    {
      id: "tech-cert",
      section: "tech",
      title: "Trust the desk certificate on agent PCs",
      summary: "Each agent browser does this once.",
      do: "On each computer agents use, open the secure status page on your phone system port once and accept the browser warning.",
      values: ["Ask your technician for the exact status page URL for your server"],
      success: "Agents no longer see Phone system offline when the server is healthy.",
      copies: [
        {
          label: "Open in agent browser once",
          text: "https://YOUR_SERVER_HOST:8089/httpstatus",
        },
      ],
    },
    {
      id: "tech-vsa-provision",
      section: "tech",
      title: "Tune Voice SIP Agent on the phone",
      summary: "Usually automatic when the laptop link starts.",
      do: "With the phone on USB debugging and adb on the laptop PATH (Google platform-tools — not downloaded from this portal), the laptop link can push settings into Voice SIP Agent 0.4.3: register to the laptop address, user infinix, direct telephone audio, earpiece not muted. If adb is missing, the bridge still runs but skips auto-tune.",
      values: [`App package: ${VOICE_SIP_AGENT_PACKAGE}`],
      success: "Voice SIP Agent status shows SIP ready and direct telephone audio.",
      copies: [
        {
          label: "Set direct telephone audio",
          text: "adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op provision --ei audio_method 2",
        },
        {
          label: "Unmute earpiece",
          text: "adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op earpiece-mute --ez on false",
        },
        {
          label: "Read app status",
          text: "adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op status",
        },
      ],
    },
  ],
  shopSteps: [
    {
      id: "shop-sim",
      section: "shop",
      title: "Put SIM cards in the phone",
      summary: "Match what you will type in SIM lines.",
      do: "Insert active SIMs. Write each number in 03xx form. Line 1 in the portal is the phone’s first SIM. Line 2 is the second SIM.",
      values: ["You can configure up to ten lines in software. A dual-SIM phone uses two."],
      success: "You know which number belongs to Line 1 and Line 2.",
    },
    {
      id: "shop-wifi",
      section: "shop",
      title: "Connect the phone and laptop to shop Wi-Fi",
      summary: "They must be on the same network.",
      do: "Join the same Wi-Fi on the Android phone and on the Windows laptop that runs the link program.",
      values: [
        "The laptop link tool today only works when Wi-Fi gives the laptop an address starting with 192.168.1",
      ],
      success: "The link window shows a laptop address starting with 192.168.1, not an error about the wrong network.",
    },
    {
      id: "shop-phone-prep",
      section: "shop",
      title: "Check the phone before downloads",
      summary: "Do this on the shop handset before any APK install.",
      do: "On the Android phone, open Chrome (or another Chromium browser), sign in to this portal as admin, and keep this Setup guide open. You will download every APK from the buttons inside the steps below — no other sites.",
      requirements: [
        "Android 8 or newer (our lab path is Android 11 dual-SIM)",
        "Working shop Wi-Fi; mobile data alone is not enough for the laptop link",
        "Settings → About phone → tap Build number seven times → Developer options enabled",
        "Developer options → USB debugging ON (needed for wireless debugging pairing on many phones)",
        "Enough storage for two APKs (~15 MB)",
      ],
      values: [
        "NEEDS CONFIRMATION: if your handset blocks unknown installs even after one-time allow, note the model for the technician",
      ],
      success: "You can open this portal as admin on the phone and see download buttons on the next steps.",
    },
    {
      id: "shop-shizuku",
      section: "shop",
      title: "Install and start Shizuku",
      summary: `Pinned build ${SHIZUKU_VERSION}.`,
      requirements: [
        "Complete the phone prep step first",
      ],
      do: "On the phone, expand this step and tap Download Shizuku. Open the downloaded APK → allow install from this browser if Android asks → Install. Open Shizuku. Start it with wireless debugging (Developer options → Wireless debugging → Pair device with pairing code). In Shizuku, tap Start and follow its on-screen steps until it reports running. After any phone restart, open Shizuku and start it again before Voice SIP Agent.",
      values: [
        "NEEDS CONFIRMATION: USB-only Shizuku start — tell your technician if wireless debugging is unavailable on your model",
      ],
      downloads: [{ fileId: "shizuku-apk", label: "Shizuku APK" }],
      success: "Shizuku shows it is running and waiting for apps.",
    },
    {
      id: "shop-vsa-install",
      section: "shop",
      title: "Install Voice SIP Agent",
      summary: `Pinned ${VOICE_SIP_AGENT_VERSION} — package ${VOICE_SIP_AGENT_PACKAGE}.`,
      requirements: [
        "Shizuku must already be running",
      ],
      do: "Tap Download Voice SIP Agent. Open the APK → Install (allow unknown apps for the browser if prompted → install → then turn that permission off again in Settings → Apps → Special access → Install unknown apps). Open Voice SIP Agent once to accept its notices. Also download the GPL source archive and license files from the buttons below and keep them with your shop records.",
      downloads: [
        { fileId: "voice-sip-agent-apk", label: "Voice SIP Agent APK" },
        { fileId: "voice-sip-agent-source", label: "Source archive (GPL)" },
        { fileId: "voice-sip-agent-license", label: "Voice SIP Agent license" },
        { fileId: "shizuku-license", label: "Shizuku license" },
        { fileId: "third-party-notices", label: "Third-party notices" },
      ],
      values: [],
      success: "Voice SIP Agent appears in the app list at the pinned version.",
    },
    {
      id: "shop-vsa-settings",
      section: "shop",
      title: "Voice SIP Agent permissions and settings",
      summary: "In order, before the laptop link test.",
      do: "Open Voice SIP Agent. Grant every permission it requests (phone, microphone, notifications). Open Health → enable Shizuku access when prompted. Choose the built-in SIP stack (8 kHz) if the app offers a stack switch; our laptop bridge targets Direct telephony (audio_method 2). Leave Call redirection alone on Android 11 (that mode needs Android 13+). Do not change takeover or audio during a live call.",
      values: [
        "Settings → Apps → Voice SIP Agent → Permissions: Phone, Microphone, Notifications allowed",
        "Health screen: Shizuku connected",
        "Wait until the technician’s laptop link window shows connected",
      ],
      success: "Health shows Shizuku connected and the app is idle, not in a call.",
    },
    {
      id: "shop-connection",
      section: "shop",
      title: "Tell the portal to use the Android phone",
      summary: "One choice on the Connection page.",
      do: "Sign in as admin. Open Connection. Select Infinix phone. Save.",
      values: ["You do not enter the phone password here"],
      success: "Overview shows Infinix phone ready, not not configured.",
      copies: [{ label: "Connection page path", text: "/admin/connection" }],
    },
    {
      id: "shop-sims",
      section: "shop",
      title: "Enter SIM numbers in SIM lines",
      summary: "These are the numbers customers see.",
      do: "Open SIM lines. Type each mobile number. Mark one line as Primary for outbound calls. Save.",
      values: ["Use 03xx or +92 format", "Exactly one primary line"],
      success: "Each active line shows Free when idle.",
      copies: [{ label: "SIM lines path", text: "/admin/sim-lines" }],
    },
    {
      id: "shop-agents",
      section: "shop",
      title: "Add agents and assign lines",
      summary: "Each salesperson needs a login and a line.",
      do: "Open Agents. Create each agent. Assign a SIM line. Share their username and password securely.",
      values: ["Agents use a Chromium browser on the desk"],
      success: "SIM lines show the agent name on the right slot.",
      copies: [{ label: "Agents path", text: "/admin/agents" }],
    },
    {
      id: "shop-test",
      section: "shop",
      title: "Place a test call",
      summary: "You place the call. Not the computer.",
      do: "Sign in as an agent. Dial a test mobile you are allowed to call. Answer on the test handset. Stay on at least one minute. Press Hang up on the desk. Check the line returns to Free.",
      values: ["Do not call real customers while testing"],
      success: "Call history shows the call ended. The line is free again.",
    },
  ],
  faq: [
    {
      question: "Connection says the phone is not configured on the server",
      answer: "The phone line password is missing on the server. Ask your technician to set it, then refresh Connection.",
    },
    {
      question: "The desk says the phone system is offline",
      answer: "The server or Asterisk is unreachable. Ask your technician to check the server and agent certificates.",
    },
    {
      question: "The Call button stays grey",
      answer: "Wait until live updates reconnect, the phone system is online, and your line is free. Read the banner at the top of the desk.",
    },
    {
      question: "The call never starts",
      answer: "Confirm Infinix is selected on Connection and the server password is set. Confirm the laptop link window is still running.",
    },
    {
      question: "No voice or the call drops quickly",
      answer: "Check the laptop link and Voice SIP Agent registration. Ask the technician to verify direct telephone audio and firewall rules.",
    },
    {
      question: "Inbound calls never show on the desk",
      answer: "Check that an agent is assigned to that SIM number and that Voice SIP Agent is registered.",
    },
  ],
};

const gatewayTrack: SetupTrack = {
  tab: "gateway",
  pageTitle: "Setup guide",
  pageDescription:
    "Connect a multi-SIM GSM box on your office network. Your technician must place the server where it can reach the box.",
  beforeYouStart:
    "If your server is only on the cloud, it cannot reach a box on office Wi-Fi unless your technician adds a private network link. Finish technician steps before testing customer calls.",
  shopRequirements: [
    "A GSM gateway with your SIM cards installed.",
    "The gateway on the same office network as your phone system.",
    "The gateway manual for SIP username, password, and per-SIM dial codes.",
    "An admin login to this portal.",
  ],
  techRequirements: [
    "Asterisk where it can open voice ports to the gateway IP.",
    "Firewall rules for voice ports between gateway and server.",
    "Gateway SIP account matching what you enter in the portal.",
  ],
  techSteps: [
    {
      id: "tech-gw-network",
      section: "tech",
      title: "Put the server and gateway on one reachable network",
      summary: "Private office addresses do not work from the cloud alone.",
      do: "Give the gateway a fixed LAN address. Place Asterisk on the same LAN or on a VPN that can see that address.",
      values: ["Typical gateway address pattern: 192.168.x.x on office routers"],
      success: "Technician can ping or open the gateway admin page from the Asterisk host.",
      copies: [{ label: "Example ping", text: "ping YOUR_GATEWAY_LAN_IP" }],
    },
    {
      id: "tech-gw-ports",
      section: "tech",
      title: "Open voice ports on the server",
      summary: "SIP and RTP must flow both ways.",
      do: "Publish UDP port 5060 and RTP range 10000–10100 on the Asterisk host. Allow the gateway IP through the host firewall.",
      values: ["Match your Docker or host configuration"],
      success: "Technician sees the gateway as reachable from Asterisk checks.",
      copies: [{ label: "Technician check command", text: "pjsip show endpoint gateway" }],
    },
    {
      id: "tech-gw-device",
      section: "tech",
      title: "Configure SIP on the gateway box",
      summary: "Must match what you type in Connection.",
      do: "In the gateway admin, set SIP server to your Asterisk host, port 5060 unless your manual says otherwise, and the username and password you will save in the portal.",
      values: ["Use G.711 voice codecs if offered"],
      success: "Gateway status shows linked or registered toward your server.",
      copies: [
        {
          label: "Typical gateway SIP fields",
          text: "SIP server: YOUR_ASTERISK_HOST\nSIP port: 5060\nUsername: YOUR_GATEWAY_SIP_USER\nPassword: YOUR_GATEWAY_SIP_PASSWORD",
        },
      ],
    },
  ],
  shopSteps: [
    {
      id: "shop-gw-sim",
      section: "shop",
      title: "Install SIMs and note numbers",
      summary: "Same numbers go into SIM lines.",
      do: "Insert SIMs per the gateway manual. Write each customer-facing mobile number.",
      values: [],
      success: "Each SIM can place a normal mobile test call from the gateway tools.",
    },
    {
      id: "shop-gw-connection",
      section: "shop",
      title: "Save the gateway in Connection",
      summary: "Enter what the box expects.",
      do: "Open Connection. Select GSM gateway. Enter the box LAN address, SIP port, username, and password. Save.",
      values: ["Password is never shown again after save"],
      success: "Connection shows password configured.",
      copies: [{ label: "Connection page path", text: "/admin/connection" }],
    },
    {
      id: "shop-gw-sims",
      section: "shop",
      title: "SIM lines: numbers and dial codes",
      summary: "The dial code picks which SIM places the call.",
      do: "Open SIM lines. Enter each number. In Prefix, type the exact code from the gateway manual for that SIM. Mark one Primary. Save.",
      values: ["Include any star or hash symbols the manual requires"],
      success: "A test call shows the expected caller ID.",
      copies: [{ label: "SIM lines path", text: "/admin/sim-lines" }],
    },
    {
      id: "shop-gw-agents",
      section: "shop",
      title: "Assign agents",
      summary: "Inbound calls need an owner.",
      do: "Open Agents. Assign each configured line to one agent.",
      values: [],
      success: "Inbound test calls ring the assigned agent desk.",
      copies: [{ label: "Agents path", text: "/admin/agents" }],
    },
    {
      id: "shop-gw-test",
      section: "shop",
      title: "Test one line, then the rest",
      summary: "Start small.",
      do: "With one SIM and one agent, place a test outbound call. Hang up from the desk. Test inbound. Repeat for each SIM.",
      values: ["Confirm voice both ways before heavy use"],
      success: "Lines return to Free and call history looks correct.",
    },
  ],
  faq: [
    {
      question: "The portal will not save GSM gateway mode",
      answer: "Fill in gateway address, username, and password on Connection, then save.",
    },
    {
      question: "Outbound calls never leave the server",
      answer: "The server cannot reach the gateway IP. Fix network or VPN with your technician.",
    },
    {
      question: "Wrong SIM or wrong caller ID",
      answer: "Fix the Prefix for that line in SIM lines using the gateway manual.",
    },
    {
      question: "Inbound never rings an agent",
      answer: "Save the SIM number and assign an agent to that line.",
    },
    {
      question: "All lines busy",
      answer: "Hang up open calls or wait until a line is free.",
    },
  ],
};

export function getSetupTrack(tab: SetupTab): SetupTrack {
  return tab === "android" ? androidTrack : gatewayTrack;
}

export function allSteps(track: SetupTrack): GuideStep[] {
  return [...track.techSteps, ...track.shopSteps];
}

export function stepStorageKey(tab: SetupTab): string {
  return `agent-line-setup-guide-v4-${tab}`;
}
export type SetupTab = "android" | "gateway";

export type GuideStep = {
  id: string;
  title: string;
  summary: string;
  do: string;
  values: string[];
  success: string;
  copies?: { label: string; text: string }[];
  links?: { label: string; href: string }[];
  section: "shop" | "tech";
};

/** Documented in upstream Voice SIP Agent README; not on Google Play. */
export const VOICE_SIP_AGENT_RELEASES = "https://github.com/sparkcyf/android-voice-sip-agent/releases";
export const SHIZUKU_RELEASES = "https://github.com/RikkaApps/Shizuku/releases";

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
    "Voice SIP Agent and Shizuku installed on the phone (APK from the project’s GitHub releases, not Google Play).",
    "An admin login to this portal for Connection, SIM lines, and Agents.",
  ],
  techRequirements: [
    "The hosted Agent Line server (VPS) with Asterisk running.",
    "A long private password for the phone line on the server.",
    "The sip-bridge service running on the server.",
    "A Windows laptop on shop Wi-Fi with Python and the shop’s SSH key for the relay.",
    "USB cable optional, for first-time phone tuning via Voice SIP Agent.",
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
      do: "On the Windows laptop that shares Wi-Fi with the phone, download the bridge file from your shop portal, set the phone-line password in the session, and run it with the shop SSH key. Leave the window open.",
      values: [
        "Download from your portal address plus /phone/sip-bridge.py",
        "The password must match what the server uses for the phone line",
      ],
      success: "The window says connected to the desk. The phone can register.",
      copies: [
        {
          label: "Download command",
          text: "Invoke-WebRequest -Uri \"https://YOUR_PORTAL_HOST/phone/sip-bridge.py\" -OutFile sip-bridge.py",
        },
        {
          label: "Run command",
          text: "$env:SIP_PASSWORD = \"YOUR_PHONE_LINE_PASSWORD\"\npython sip-bridge.py --key siprelay.key",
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
      do: "With the phone on USB debugging, the laptop link can push settings into Voice SIP Agent: register to the laptop address, user infinix, direct telephone audio, earpiece not muted, call takeover on.",
      values: ["App package: io.github.sparkcyf.voicesipagent"],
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
      id: "shop-vsa",
      section: "shop",
      title: "Install Shizuku and Voice SIP Agent",
      summary: "Download APKs from GitHub. This app is not on Google Play.",
      do: "On the phone, install and start Shizuku using wireless debugging or USB, as its instructions explain. Download the latest Voice SIP Agent APK from the project releases page and install it. Open Voice SIP Agent, grant Shizuku in Health, and wait until the technician’s laptop link is running. Check that the app shows registered or ready.",
      values: [
        "Do not change takeover or audio settings during an active call",
        "If audio fails, ask the technician to rerun the phone tune step",
      ],
      links: [
        { label: "Shizuku releases", href: SHIZUKU_RELEASES },
        { label: "Voice SIP Agent releases", href: VOICE_SIP_AGENT_RELEASES },
      ],
      success: "The app shows it is registered and idle.",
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
  return `agent-line-setup-guide-v3-${tab}`;
}
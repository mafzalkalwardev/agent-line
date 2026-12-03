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
  requirements?: string[];
  downloads?: SetupDownloadRef[];
  section: "tech";
};

export type OwnerConfirmQuestion = {
  id: string;
  text: string;
};

export type OwnerBatteryBrand = {
  id: string;
  name: string;
  steps: string[];
};

export type OwnerWizardStep = {
  id: string;
  title: string;
  actions: string[];
  pictureLabel: string;
  screenshotHints: string[];
  workedIf: string;
  didntWork: string[];
  downloads?: SetupDownloadRef[];
  portalLinks?: { href: string; label: string }[];
  confirmQuestions?: OwnerConfirmQuestion[];
  showRebootHelp?: boolean;
  batteryBrands?: OwnerBatteryBrand[];
  installerNote?: string;
};

/** Shown on the owner wizard — product limit today, not installer blame. */
export const OWNER_ONE_PHONE_LIMIT =
  "This build connects one shop Android phone on the server (login name infinix). A second handset needs a new server account and installer work; Connection only offers Infinix phone until that is built.";

export const OWNER_BATTERY_BY_BRAND: OwnerBatteryBrand[] = [
  {
    id: "infinix-tecno",
    name: "Infinix / Tecno (HiOS)",
    steps: [
      "Settings → Battery → find Voice SIP Agent and Shizuku → set unrestricted or no restriction.",
      "Settings → Special app access → Autostart (or App launch) → turn on for both apps.",
      "Open recent apps → long-press Voice SIP Agent → lock or pin so Android does not close it.",
    ],
  },
  {
    id: "xiaomi",
    name: "Xiaomi / Redmi (MIUI)",
    steps: [
      "Security app → Permissions → Autostart → allow Voice SIP Agent and Shizuku.",
      "Settings → Battery → app battery saver → No restrictions for both apps.",
      "Recent apps → pull down on Voice SIP Agent to lock it.",
    ],
  },
  {
    id: "samsung",
    name: "Samsung",
    steps: [
      "Settings → Battery → Background usage limits → add both apps to Never sleeping apps.",
      "Settings → Apps → Voice SIP Agent → Battery → Unrestricted.",
      "Recent apps → lock Voice SIP Agent if offered.",
    ],
  },
];

export const OWNER_SHIZUKU_AFTER_REBOOT = [
  "Open Developer options → Wireless debugging → turn on if it reset.",
  "Open Shizuku → start again with the pairing steps your installer showed you.",
  "Open Voice SIP Agent → Health → confirm Shizuku is connected before you test calls.",
];

/** Pinned Voice SIP Agent build; package must match laptop bridge ADB receiver. */
export const VOICE_SIP_AGENT_PACKAGE = "io.github.sparkcyf.voicesipagent";
export const VOICE_SIP_AGENT_VERSION = "0.4.3";
export const SHIZUKU_VERSION = "13.5.4";

export type FaqItem = {
  question: string;
  answer: string;
};

export const REBOOT_HELP = {
  title: "After the phone or laptop restarts",
  phone: "Wireless debugging often turns off after a phone reboot. Repeat the Shizuku start steps your installer showed you, then open Voice SIP Agent and check it still looks ready.",
  phoneList: OWNER_SHIZUKU_AFTER_REBOOT,
  laptop:
    "Open the same folder as before → double-click start-laptop-link → leave the window open until it says connected. If voice fails, ask the installer to run the phone tune again on the technician page (step 6).",
};

export const OWNER_WIZARD_STEPS: OwnerWizardStep[] = [
  {
    id: "owner-sim",
    title: "Put your SIM cards in the phone",
    actions: [
      "Turn off the phone, open the SIM tray, and put your working SIM cards in slot 1 (and slot 2 if you use two).",
      "Turn the phone on and make sure each SIM shows signal bars.",
      "Write down each number; in SIM lines tray slot 1 = Line 1 and slot 2 = Line 2. Primary picks default outbound.",
    ],
    pictureLabel: "Your photo: SIM tray with cards installed",
    screenshotHints: [
      "SIM tray open with cards in place",
      "Phone status bar showing signal on each SIM (if dual SIM)",
    ],
    workedIf: "You know both numbers (or your single number) and the phone can make a normal call from the phone’s own dialer.",
    didntWork: [
      "No signal → reseat the SIM or try the card in another phone.",
      "Wrong slot → note which tray slot matches Line 1 in the portal.",
    ],
    confirmQuestions: [{ id: "owner-sim-signal", text: "Did the phone show signal bars?" }],
  },
  {
    id: "owner-wifi",
    title: "Same Wi‑Fi for phone and laptop",
    actions: [
      "On the phone, open Settings → Wi‑Fi and join your shop Wi‑Fi (not guest Wi‑Fi if it is isolated).",
      "On the shop laptop, open Wi‑Fi and join the same network name.",
      "On the laptop, open this portal in the browser and stay signed in as admin (for downloads in the next steps).",
    ],
    pictureLabel: "Your photo: Wi‑Fi settings on phone and laptop showing the same network name",
    screenshotHints: [
      "Phone Wi‑Fi screen with shop network connected",
      "Laptop Wi‑Fi screen with the same network name",
    ],
    workedIf: "Both devices show connected to the same network name.",
    didntWork: [
      "Laptop on guest Wi‑Fi → move it to the main shop Wi‑Fi.",
      "Phone on mobile data only → turn on Wi‑Fi and join the shop network.",
    ],
    confirmQuestions: [{ id: "owner-wifi-same", text: "Do both devices show the same Wi‑Fi name?" }],
  },
  {
    id: "owner-install-apps",
    title: "Install the two phone apps from this portal",
    actions: [
      "On the phone, open Chrome (or your browser), go to this same portal, sign in as admin, and open Connect your phone.",
      "Tap Download Shizuku on this step, open the file, tap Install (if Android asks, allow install from this browser once, then install).",
      "Tap Download Voice SIP Agent on this step, install the same way, then open the app once.",
    ],
    pictureLabel: "Your photo: portal download buttons on the phone browser or the install finished screen",
    screenshotHints: [
      "Phone browser on this step with both download buttons visible",
      "Android install prompt (Install / Done) for each app",
      "Both apps visible in the phone’s app list",
    ],
    workedIf: "Both apps are installed and you can open each one from the app drawer.",
    didntWork: [
      "Download blocked → allow Install unknown apps for Chrome, install, then turn that permission off again.",
      "Download button grayed out → sign in as admin on the phone; if still grayed, ask installer to refresh shop downloads on the server.",
    ],
    downloads: [
      { fileId: "shizuku-apk", label: "Shizuku" },
      { fileId: "voice-sip-agent-apk", label: "Voice SIP Agent" },
    ],
    showRebootHelp: true,
    confirmQuestions: [{ id: "owner-apps-installed", text: "Did you see both apps in your app list?" }],
  },
  {
    id: "owner-permissions",
    title: "Turn on permissions and Shizuku",
    actions: [
      "Open Shizuku → follow its start steps (your installer usually uses wireless debugging in Developer options; if unsure, ask the installer).",
      "Open Voice SIP Agent → Health → allow Shizuku when asked.",
      "Allow Phone, Microphone, and Notifications if Android asks.",
    ],
    batteryBrands: OWNER_BATTERY_BY_BRAND,
    pictureLabel: "Your photo: Shizuku running screen and Voice SIP Agent Health showing Shizuku allowed",
    screenshotHints: [
      "Shizuku screen showing it is running",
      "Voice SIP Agent Health with Shizuku connected or allowed",
      "Android permissions screen for Voice SIP Agent (all allowed)",
    ],
    workedIf: "Shizuku is running and Voice SIP Agent Health does not show a red error about Shizuku.",
    didntWork: [
      "Shizuku stopped after phone restart → repeat the first action (see After a reboot below).",
      "Health still red → ask installer; do not change audio settings during a call.",
      "Calls drop or one-way audio → ask installer to run technician step 6 (phone tune). The laptop link needs USB debugging and adb to push direct telephone audio.",
    ],
    showRebootHelp: true,
    confirmQuestions: [
      { id: "owner-shizuku-running", text: "Did Shizuku show running?" },
      { id: "owner-health-ok", text: "Did Health show Shizuku OK?" },
    ],
  },
  {
    id: "owner-laptop",
    title: "Start the laptop link and leave it open",
    actions: [
      "On the laptop, download Laptop link (sip-bridge.py) and Windows starter (double-click) from the buttons below into one folder (for example C:\\AgentLine\\Link).",
      "Put the key file your installer gave you in that same folder (it is never downloaded from this portal).",
      "Double-click start-laptop-link → enter the phone line password your installer gave you → leave the window open all day.",
    ],
    installerNote:
      "Keep USB debugging on the phone and install Google platform-tools (adb) on the laptop so the link can run technician step 6 (direct telephone audio). Without adb, the window may say connected but voice often fails.",
    pictureLabel: "Your photo: open command window with connected wording (blur the key file if you share the photo)",
    screenshotHints: [
      "Laptop folder showing the script, the starter, and the key file",
      "Command window open with connected visible",
    ],
    workedIf: "The window stays open and says the link is connected (wording your installer trained you to expect).",
    didntWork: [
      "Python not found → installer installs Python 3 on the laptop.",
      "Key file missing → ask installer for the key file; never paste it in chat.",
      "Window closes → run the starter again; if it keeps failing, call installer.",
    ],
    downloads: [
      { fileId: "laptop-link-py", label: "Laptop link (sip-bridge.py)" },
      { fileId: "laptop-link-bat", label: "Windows starter (double-click)" },
    ],
    showRebootHelp: true,
    confirmQuestions: [{ id: "owner-laptop-connected", text: "Is the laptop window still open and connected?" }],
  },
  {
    id: "owner-portal",
    title: "Tell the portal your numbers and who uses them",
    actions: [
      "Open Connection → select Infinix phone → tap Save connection (only if your installer said the server is ready).",
      "Open SIM lines → type each mobile number → mark one line as Primary → Save SIM lines.",
      "Open Agents → add each salesperson → assign a line to each.",
    ],
    pictureLabel: "Your photo: SIM lines page with numbers filled, or Agents page with names assigned",
    screenshotHints: [
      "Connection with Infinix phone selected and saved",
      "SIM lines with numbers and one Primary",
      "Agents with at least one agent and a line assigned",
    ],
    workedIf: "Overview shows your phone option ready (per installer), SIM lines show Free, and each agent has a line.",
    didntWork: [
      "Save greyed out on Connection → nothing changed; pick Infinix and try again.",
      "Can’t save SIM lines → fill every line row as your installer expects.",
      "Installer banner still showing → stop and call installer before testing calls.",
    ],
    portalLinks: [
      { href: "/admin/connection", label: "Connection" },
      { href: "/admin/sim-lines", label: "SIM lines" },
      { href: "/admin/agents", label: "Agents" },
    ],
    confirmQuestions: [{ id: "owner-agents-added", text: "Did you add at least one agent with a line?" }],
  },
  {
    id: "owner-test-call",
    title: "Place one test call",
    actions: [
      "Sign out of admin, then sign in on the same login page as your test agent (Admin → Agents creates the account and assigns a line).",
      "Dial a test mobile number you are allowed to call → tap Call.",
      "Answer on that handset, talk briefly, then tap Hang up on the desk and check the line shows Free again.",
    ],
    pictureLabel: "Your photo: desk with call connected or call history row for the test",
    screenshotHints: [
      "Agent desk during ringing or connected state",
      "Call history row showing the test call ended",
      "SIM lines or desk showing line Free after hang up",
    ],
    workedIf: "The call connected, you heard voice both ways (or installer confirms audio), and the line returned to Free.",
    didntWork: [
      "Call button grey → wait for phone system online on desk; laptop window must be open (previous step).",
      "Call fails immediately → installer check; repeat Wi‑Fi, apps, and laptop steps after any reboot.",
      "No voice both ways → installer re-runs technician step 6, then Health must show SIP ready and direct telephone audio.",
    ],
    confirmQuestions: [{ id: "owner-test-ok", text: "Did the test call work?" }],
  },
];

export const OWNER_FAQ: FaqItem[] = [
  {
    question: "Connection still says the phone is not set up on the server",
    answer: "Ask your installer to finish technician setup first, then refresh Connection.",
  },
  {
    question: "The desk says the phone system is offline",
    answer: "Ask your installer to check the server. Agents may need to trust the desk certificate once.",
  },
  {
    question: "The Call button stays grey",
    answer: "Wait until the desk shows phone system online, your line is free, and the laptop link window is still open.",
  },
  {
    question: "No voice or the call drops quickly",
    answer:
      "Keep the laptop link open. Ask the installer to run technician step 6 (phone tune with adb). In Voice SIP Agent Health, look for SIP ready and direct telephone audio.",
  },
  {
    question: "Shizuku stopped after I restarted the phone",
    answer:
      "Turn wireless debugging on again in Developer options, start Shizuku, then open Voice SIP Agent. See the After a reboot section on this guide.",
  },
  {
    question: "Can I add a second shop phone?",
    answer:
      "Not in this portal build alone. Today one server account (infinix) is wired up. A second handset needs installer changes on the server and Connection.",
  },
];

export const TECH_ONE_PHONE_NOTE =
  "One shop phone endpoint today: server env INFINIX_SIP_PASSWORD, SIP user infinix, Connection mode Infinix phone. A second physical phone needs another PJSIP account and product work — not only portal setup.";

const androidTechSteps: GuideStep[] = [
  {
    id: "tech-password",
    section: "tech",
    title: "Set the phone line password on the server",
    summary: "The server will not accept the phone until this is done.",
    do: "On the hosted server, set the environment variable for the Infinix phone password. Use a long random value. Do not put it in the portal or in chat. This build uses one SIP login name (infinix) for the shop handset.",
    values: [
      "Login name the phone will use: infinix",
      "Password: only on the server environment (INFINIX_SIP_PASSWORD)",
      TECH_ONE_PHONE_NOTE,
    ],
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
    summary: "This connects shop Wi‑Fi to the server.",
    do: "On the Windows laptop, sign in to this portal as admin. Download the laptop link script and the Windows starter into one folder (for example C:\\AgentLine\\Link). Place siprelay.key in that same folder — hand off the key by USB or your shop’s secure process; it is never in portal downloads. Install Python 3 from python.org if needed. Double-click start-laptop-link.bat or run python sip-bridge.py --key siprelay.key. Leave the window open.",
    values: [
      "Success text includes connected to the desk and no ssh errors",
      "SIP password is the server phone-line password, not your portal login",
    ],
    success: "The window says connected to the desk. The phone can register.",
    requirements: [
      "Windows 10 or 11 on shop Wi‑Fi (192.168.1.x address on the laptop today)",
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
    do: "When the bridge program asks, approve the firewall prompt. The current tool opens UDP ports for voice on the laptop for phones on the same Wi‑Fi.",
    values: [
      "Required today: shop Wi‑Fi must give the laptop an address starting with 192.168.1",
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
    values: ["Use the exact status page URL for your server"],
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
    summary: "Call-quality step — do this when audio fails or after major phone changes.",
    do: `With USB debugging on the phone and adb on the laptop PATH (Google platform-tools — not from this portal), the laptop link re-arms the phone when it starts: starts Shizuku if it stopped (every reboot), turns the patched Voice SIP Agent (.agentline) in-app call capture back on, registers to the laptop as user infinix, sets direct telephone audio (audio_method 2) and unmutes the earpiece. Infinix/Transsion phones need the patched .agentline app (docs/INFINIX_IN_APP_CAPTURE.md); the official app cannot record call audio there. Without adb, the bridge still runs but skips this — the usual cause of calls hanging up about 3 seconds after pickup. If calls drop after a reboot, double-click Fix phone audio with no call in progress and read the [phone] FIX lines. Also turn off Wi-Fi calling for both SIMs and any built-in auto call recording.`,
    downloads: [{ fileId: "phone-fix-bat", label: "Fix phone audio (double-click)" }],
    values: [
      `App package: ${VOICE_SIP_AGENT_PACKAGE}`,
      "Success: SIP ready and direct telephone audio in app status",
      "If voice fails: run the copy commands below or restart the laptop link with adb working",
    ],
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
];

const gatewayTechSteps: GuideStep[] = [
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
];

export const ANDROID_TECH_REQUIREMENTS = [
  "The hosted Agent Line server (VPS) with Asterisk running.",
  "A long private password for the phone line on the server.",
  "The sip-bridge service running on the server.",
  "A Windows laptop on shop Wi‑Fi with Python 3, free disk space, and the shop’s SSH relay key (never downloaded from the portal).",
  "Optional: USB debugging + Google Android platform-tools (adb on PATH) for phone tuning — not bundled here (Apache 2.0).",
];

export const GATEWAY_TECH_REQUIREMENTS = [
  "Asterisk where it can open voice ports to the gateway IP.",
  "Firewall rules for voice ports between gateway and server.",
  "Gateway SIP account matching what you enter in the portal.",
];

export function getAndroidTechSteps(): GuideStep[] {
  return androidTechSteps;
}

export function getGatewayTechSteps(): GuideStep[] {
  return gatewayTechSteps;
}

export function ownerStepStorageKey(): string {
  return "agent-line-setup-owner-v1";
}

export function ownerConfirmStorageKey(): string {
  return "agent-line-setup-owner-confirm-v1";
}

export function techStepStorageKey(mode: "android" | "gateway"): string {
  return `agent-line-setup-tech-v2-${mode}`;
}
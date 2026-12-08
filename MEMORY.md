# Memory

## Decisions

- 2026-12-01 — Folder name `agent-line` — Tony chose it for the portal and the PBX config.
- 2026-12-01 — Asterisk owns SIP, the queue, and media — the portal must not grow its own SIP stack.
- 2026-12-01 — One queue rings every free agent — first answer takes the call.
- 2026-12-01 — Ten SIM rows, one primary — outbound hunt takes the primary when it is idle, then the lowest other idle slot.
- 2026-12-01 — Store Pakistani numbers as `+92` and dial the gateway with a leading `0` — short codes stay as dialed, and `00` asks before originate.
- 2026-12-01 — `SESSION_SECRET`, `AMI_SECRET`, `GATEWAY_HOST`, and `GATEWAY_SIP_PASSWORD` are environment variables — they are not stored in SQLite or in git.
- 2026-12-01 — Simulate trunk is an Asterisk Local channel — the agent screens call the same originate path before and after the gateway arrives.


- 2026-12-02 — Infinix call drops ~3s after answer when Voice SIP Agent stays on `audio_method=0:auto` with `earpiece_mute=on`. Set Direct telephony (`audio_method=2`) and `earpiece-mute` off so the GSM audio tap stays up until desk Hang up. The laptop `sip-bridge.py` provision path applies this on connect.
- 2026-12-02 — SIP/RTP bridge TCP `sendall` must hold the lock for the whole frame; SIP+RTP races corrupt framed packets. Relay RTCP on 20051 and rewrite `a=rtcp` to the relay, not the phone LAN address.
- 2026-12-02 — `socket.create_connection(..., 0.3)` is only a probe. Leave the timeout on the SSH socket and the next idle read kills the tunnel. Call `settimeout(None)` and ignore `TimeoutError` in the reader. Windows must allow inbound UDP 5060 and 10000–10100 from `192.168.1.0/24` or the phone’s RTP never arrives.
- 2026-12-02 — Relay reconnect handoff must be identity-checked: when a new laptop socket replaces an old one, the old handler must not clear `self.client` or log the new connection as disconnected. Watchdog `fix-audio` must only reapply Direct telephony/unmute and be rate-limited; it must not toggle SIP takeover.
- 2026-12-02 — The laptop relay must close every UDP socket and stop its reader threads when an SSH session ends. On Windows, `SO_REUSEADDR` allowed stale `sip-bridge` reconnect sessions to share port 5060/RTP ports, so packets could land on abandoned readers and registration timed out. Do not share these listeners; clean up before reconnecting.
- 2026-12-02 — On the Infinix X697 (Android 11/API 30), Voice SIP Agent 0.4.3 with PJSUA2 + Direct telephony fails to open the legacy 16 kHz `AudioRecord` (`UnsupportedOperationException: Cannot create AudioRecord`) after the cellular leg connects, then ends with `NETWORK_ERROR`. The supported built-in SIP stack uses an 8 kHz tap and is the current handset workaround; registration is verified, but 8 kHz call audio still needs an answered test. Keep #7/#8 open until sustained RTP and browser audio are proven.
- 2026-12-02 — The Infinix X697 / Android 11 also fails on Voice SIP Agent 0.4.3 built-in 8 kHz: four `Cannot create AudioRecord` errors after cellular answer, then app ends the leg with `NETWORK_ERROR`. Device check confirmed app 0.4.3, Shizuku 13.5.4, built-in stack, Direct telephony, audioReady, earpiece mute off. Call redirection requires Android 13+; no more calls on this unchanged handset path. Prefer a tested GSM/SIP gateway or another handset whose cellular tap is verified.
- 2026-12-02 — Infinix X697 capture root cause: Transsion `AppOpsService` only allows RECORD_AUDIO for uids with the foreground-microphone capability, so the Shizuku helper (uid 2000) can never record. Fix: patched Voice SIP Agent `io.github.sparkcyf.voicesipagent.agentline` taps call audio in its own FGS process, with shell lending CAPTURE_AUDIO_OUTPUT and MODIFY_PHONE_STATE via an `am instrument -w` delegation. This must be re-armed after every reboot (see `docs/INFINIX_IN_APP_CAPTURE.md`). Not yet proven on an answered call.
- 2026-12-02 — `line-call` and `line-hold` must not have an absolute connected-call timer; `TIMEOUT(absolute)=0` disables that cap. The browser Hang up API waits for Asterisk's line channels to clear before completing the call record and UI. Pushed as `ab9b5dd`; still deploy and verify live before closing #7.

- 2026-12-03 — "Drops ~3 s after pickup" on the Infinix matches Voice SIP Agent 0.4.3 `CellularLeg.openAudio`: after the GSM callee answers it retries the call-audio tap 4 times (300+600+900+1200 ms = 3.0 s) and then `abortAudio("audio setup failed")` hangs up with NETWORK_ERROR. That is the phone app, not Asterisk; confirm with the app log (`cell N audio open failed … retry 1..4`, `audio unavailable`). No relay or dialplan change can fix a handset whose call-audio tap will not open.
- 2026-12-03 — Never loop AudioSocket on the originate Local leg (`line-hold`). If it ever runs (early media), it and `infinix-media` share one AUDIO_ID; the audio server now hangs the older socket up cleanly instead of leaving it unpumped, because an idle AudioSocket hangs its channel up after 2 s and takes the answered call with it.
- 2026-12-03 — Voice SIP Agent does not implement early media (its README says so; 180 has no SDP), so the browser cannot hear the network's real ringback or busy tone. The desk plays ringback only after the phone's SIP 180 (`Newstate Ringing` on PJSIP/infinix) and plays a busy or unreachable tone from `UserEvent LineDialResult` (Dial `DIALSTATUS`).
- 2026-12-03 — Agent Line Gateway phones register to Asterisk themselves as `gw01`–`gw10`, one account per SIM line. A line stays on the laptop `infinix` path until that phone redeems its provisioning token. The QR holds a one-time token, not the SIP password. Transsion call audio still has to run inside the app process (`app_capture=on`).
- 2026-12-03 — Gateway app 1.0.2 posts `POST /api/gateway/health` with the phone's SIP username and password about once a minute. The portal keeps the latest report and 50 history rows per `gwNN`. An admin can queue only `report`, `retry_shizuku`, or `reregister_sip`. The stored report never includes the SIP password.
- 2026-12-08 — Laptop bridge self-update compares `BRIDGE_NUMBER`, not the build name. Build 7 (`2026-12-08-build7`) is the first numbered build and its name sorts after every shipped name through `2026-12-03-hold6`, so a laptop still on string compare installs it at the next start. `/phone/sip-bridge.py`, `/phone/refresh-bridge.ps1`, and Admin → Setup guide all come from `asterisk/sip-bridge/laptop-client.py` (the script downloads that current file). Restart the laptop bridge once after deploy. The check runs only at startup.
- 2026-12-03 — What kept Infinix calls up (54b081b, matches the Voice SIP Agent README troubleshooting): Shizuku running, Direct telephony (`audio_method 2`), earpiece mute off, then takeover off/on. Shizuku stops on every reboot and earpiece mute stops direct capture, and either one brings the 3 s drop back. Bridge `2026-12-03-hold6` re-applies all of it at startup (starting Shizuku over USB adb if it is down, force-stopping and relaunching the app first); `fix-phone-audio.bat` (`--phone-only --diag phone-check.txt`) does the same without the desk link. Self-update no longer replaces a newer local build with an older desk copy. If the check is clean and calls still drop with `Cannot create AudioRecord`, the handset cannot open its call-audio tap; check Wi-Fi calling (README: `audio mode=3` drop) and built-in auto call recording, then change handset or use a GSM/SIP gateway.

## Stack

- Next.js App Router, React, GSAP, and Framer Motion — the free-stack default for a web app, and the PRD already names Next.js.
- SQLite through Drizzle and `better-sqlite3` — the PRD stores customers, calls, agents, and SIM rows.
- Vitest — the free-stack test runner. `npm test` is `vitest run`.
- Asterisk in Docker and SIP.js — named by the PRD. The portal does not implement SIP.
- Local scrypt sessions instead of better-auth — the PRD needs admin-created agent roles and a retrievable SIP password, not public sign-up or GitHub OAuth.

## Paid later

- 2026-12-01 — No public homepage — the PBX stays on the office LAN. Unpaid next step: install Docker Desktop, then `docker compose up -d --build` and `npm start` on that PC.
- A cloud PBX or hosted SIP trunk — the office gateway is on the LAN, and a hosted trunk would drop the ten physical SIMs.
- A hardware desk phone per agent — the browser is the endpoint the agents already share.
- Hosted Postgres, Sentry, a custom domain, a VPS, paid auth, and paid analytics — one office machine, local accounts, and no public site.

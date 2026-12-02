# Codex handoff — Agent Line Infinix hold

Copy everything below the line into Codex as a **single prompt**.

---

You are Codex finishing Agent Line (Pakistani ecommerce calling desk). Work AFK until done. Do not ask Tony questions unless a secret is missing.

## Repo / remotes

- GitHub (source of truth for issues): https://github.com/mafzalkalwardev/agent-line
- Clone / pull `main` at commit `54b081b` or newer (`docs: record GitHub deploy…` if present)
- Live VPS: `ubuntu@89.168.127.135` (Oracle). Portal `https://agentline.89.168.127.135.nip.io` (Next on host `:3050`). Asterisk on host. SIP bridge systemd `sip-bridge`.
- SSH key for VPS ops is already on Tony’s machines as `oracle_indus` / known deploy key. Laptop bridge key is `siprelay.key` (port-forward only to `127.0.0.1:17950`).
- GitHub Issues tracker + Matt Pocock triage labels are configured under `docs/agents/`. Labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.

## Hard rules

- Read `PROJECT_STATUS.md`, `MEMORY.md`, `AGENTS.md`, `DESIGN.md`, `SECURITY.md`, `docs/RUNBOOK.md` before editing.
- Asterisk owns every call. Do **not** add a SIP stack, WhatsApp, SMS blasts, predictive dialing, or caller-ID replacement.
- Gateway host, gateway SIP password, AMI/session secrets stay in env / out of git.
- Keep the theme in `DESIGN.md`.
- Prefer the free stack in `MEMORY.md`.
- Times for Tony: America/New_York.
- Do not dropLine / hang customer calls except when testing with an agreed test number.
- Commit on `main` (or `cursor/*-6141` if you must branch). Push GitHub. Do not open a PR unless asked.
- If `gh` push fails on `.github/workflows` with missing `workflow` scope, keep workflow files byte-identical to GitHub `main` and push code-only commits.

## What is already done

### Product / portal

- Next.js desk: login, dialpad, customers, admin SIMs, history, click-to-call, live call UI, Hang up (second tap / confirm path).
- SQLite + Drizzle; Vitest; scrypt sessions.
- Host Asterisk (not only Docker): PJSIP endpoint `infinix`, AMI originate, dialplan `infinix-out` / `infinix-media` / `line-hold` / `line-call`.
- Outbound: `Local/01-<num>@infinix-out` with `X-VSA-Dial` + `X-VSA-SIMSLOT`; desk slot 1 = Android slot 0 (Zong `+923113980246`).
- After answer: `U(infinix-media)` runs `Playback(beep)` then looping `AudioSocket` on **PJSIP/infinix** with **empty Dial timeout** so answered calls are not killed at 60s.
- Local/;1 sits on `line-hold` silence; real media is on the Infinix channel.
- Browser PCM path: AudioSocket `:9092`, WS `/call-audio` `:9093`, comfort tone in `lib/audio-packet.ts` (loud enough for handset energy).
- One-click hangup / BYE retry logic in `lib/runtime.ts` / outbound path.

### Oracle UDP bypass

- Oracle security list blocks inbound UDP. Laptop on Wi-Fi with phone runs `sip-bridge.py` → SSH `-L 17950` → VPS `/opt/sip-bridge/server.py`.
- SDP rewrite: Asterisk advertises laptop LAN (`192.168.1.3`); phone media rewritten to `127.0.0.1:20050`; RTCP on `20051`; ICE candidates stripped.
- TCP framed SIP/RTP: `sendall` under lock (no SIP/RTP interleave). Laptop client dual-sends RTP; self-update + reconnect loop; on connect desk can send `fix-audio`.
- Download: https://agentline.89.168.127.135.nip.io/phone/sip-bridge.py  
  Helpers: `fix-audio.ps1`, `refresh-bridge.ps1`.

### Root cause of the 3s drop (proven)

- Asterisk is **not** on a 3s timer. After answer, phone sends ~130–141 RTP then stops; desk keeps sending RTP; phone often never answers BYE.
- Voice SIP Agent status was `audio_method=0:auto` and `earpiece_mute=on`. Official troubleshooting: set **Direct telephony** (`--ei audio_method 2`) and **earpiece-mute off**. Without that, media never bridges → handset clears GSM locally.
- Updated laptop bridge **provisions those settings on start**.
- Live as of 2026-12-02 2:43pm America/New_York: laptop `192.168.1.3` printed `connected to the desk`. Voice SIP Agent: `ready=true`, `takeover=on`, `sip=ready` (pjsua2), `audio_method=2:direct`, `audioReady=true`, `earpiece_mute=off`. Desk answered `SIP/2.0 200 OK` on REGISTER. **Leave that process running.** Do not kill it to re-download.
- Desk copy build `2026-12-02-hold2` now includes the two local fixes: `settimeout(None)` after the 0.3s SSH probe (plus reader ignores `TimeoutError`), and Windows firewall rules for UDP 5060,10000–10100 from `192.168.1.0/24` with a UAC elevation fallback. Self-update is safe only against this build or newer. If the running window was started with `--no-update`, keep it that way until the call proof is done.

### Matt Pocock / issues

- Tracker docs already in `docs/agents/` (GitHub, triage labels, single-context domain).
- Open issues:
  - **#6** `ready-for-human` — Docker Desktop two-browser Asterisk trial (optional / office PC).
  - **#7** `ready-for-agent` — Keep answered Infinix GSM calls up until desk Hang up (**do this first**).
  - **#8** `ready-for-agent` — Browser far-end audio (blocked by #7).

## Your job (complete in order)

### 1) Finish #7 — hold until Hang up (priority)

Work on Tony’s **Wi-Fi laptop** (same LAN as Infinix `192.168.1.9`), not only the VPS.

1. Do **not** stop the bridge that is already connected and registered. Registration and `audio_method=2` / mute off are already proven. A restart drops the phone.
2. If that process has died, start the desk copy (build `2026-12-02-hold2` or newer). It no longer closes SSH after 0.3s and it opens the firewall:
   ```powershell
   Invoke-WebRequest -Uri https://agentline.89.168.127.135.nip.io/phone/sip-bridge.py -OutFile sip-bridge.py
   $env:SIP_PASSWORD = "<existing SIP password>"
   python sip-bridge.py --key siprelay.key
   ```
   Expect `bridge build 2026-12-02-hold2`, `connected to the desk`, and `firewall udp 5060,10000-10100 open`. Approve the UAC prompt if Windows asks. Do not pass `--no-update` unless the desk file is older than the local file.
3. From the desk (shop user), place one test outbound call. After answer, leave it up **≥60 seconds**.
4. Prove in `journalctl -u sip-bridge` that `rtp from phone` climbs past 250/500 (not stuck ~130).
5. Press desk **Hang up**; confirm channels clear and the mobile returns to idle.
6. Comment proof on GitHub #7 and close #7.

VPS useful commands:

```bash
ssh ubuntu@89.168.127.135
sudo journalctl -u sip-bridge -f
sudo asterisk -rx 'core show channels concise'
sudo asterisk -rx 'pjsip show contacts'
```

Shop login is the desk agent account already on the VPS env (do not commit passwords).

### 2) Finish #8 — desk hears far end

Only after #7 is green.

- Fix `use-call-audio` / AudioSocket path so browser peak is non-zero for far-end audio on an answered call.
- Keep mic path working; cover empty/loading/error.
- Comment + close #8.

### 3) Hygiene

- Update `PROJECT_STATUS.md` / `MEMORY.md` with the proof.
- Commit + push to GitHub `main` (preserve workflow file scope limits).
- Sync any VPS `/opt/sip-bridge/server.py` + `/etc/asterisk/extensions.conf` if you change them; `systemctl restart sip-bridge` / `asterisk -rx 'dialplan reload'`.
- Do not force customer GSM spam; use the known test numbers Tony already used.

### 4) Optional / human (#6)

Leave #6 for a human with Docker Desktop unless Tony explicitly wants it now.

## Definition of done

- [ ] #7 closed with log proof of sustained RTP + Hang up
- [ ] #8 closed with audible far-end in the desk browser (or explicit waiver with evidence)
- [ ] GitHub `main` pushed; VPS running matching bridge/dialplan
- [ ] No secrets committed

## Files to know

| Area | Path |
| --- | --- |
| Dialplan | `asterisk/conf/extensions.conf` (`infinix-out`, `infinix-media`, `line-hold`) |
| VPS bridge | `asterisk/sip-bridge/server.py` → `/opt/sip-bridge/server.py` |
| Laptop bridge | `asterisk/sip-bridge/laptop-client.py` → `/var/www/agentline-phone/sip-bridge.py` |
| Originate / hangup | `lib/outbound.ts`, `lib/runtime.ts` |
| Browser audio | `components/use-call-audio.ts`, `lib/call-audio-server.ts`, `lib/audio-packet.ts` |
| PJSIP media_address | `lib/asterisk-files.ts` (`media_address=192.168.1.3`) |

Start at **#7** immediately. Do not stop after docs—prove the live call.

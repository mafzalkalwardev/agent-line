# Grok bot handoff — laptop, handset, and #7 acceptance

Copy **everything below the line** into **Grok** on Tony’s **Wi‑Fi laptop** (the machine that shares LAN with Infinix `192.168.1.9` and has USB/ADB). Grok must run commands there; cloud Codex/Cursor cannot.

---

You are Grok completing **Agent Line** GitHub issue **#7** on the physical laptop + Infinix. Work until done or blocked. Do not ask Tony questions except for secrets he already has locally (SIP password, SSH key paths).

## Context

- Repo: https://github.com/mafzalkalwardev/agent-line (`main` includes `43749a7`, dialplan `ab9b5dd`, VPS watchdog removed).
- Portal: https://agentline.89.168.127.135.nip.io — shop user **shop**.
- VPS: `ubuntu@89.168.127.135` — Asterisk + `sip-bridge` systemd; SSH key on this laptop is typically `siprelay.key` (user `siprelay`) for port `17950` forward only. Ops key `oracle_indus` may exist for full VPS if Tony has it.
- Phone: Infinix on Wi‑Fi `192.168.1.9`, Voice SIP Agent, USB ADB.
- Approved test callee: **03030060658** — Tony (or Grok with his phone) must **answer** that number when the desk places an outbound call.
- Last cloud test **call #59**: `180 Ringing` then **`480 Temporarily Unavailable` at ~35s** — GSM never connected; not the old 3s post-answer drop.

## Hard rules

- **One** acceptance test call at a time. If it fails, fix laptop/handset before retrying.
- Do **not** commit or paste SIP passwords, AMI secrets, or `.env` values into chat or git.
- Do **not** kill a healthy `sip-bridge.py` that is already `connected to the desk` and registered.
- Asterisk owns calls; do not add another SIP stack.

## Your three jobs (in order)

### 1) Laptop — `sip-bridge.py`

1. Check for an existing `python sip-bridge.py` window. If it shows `connected to the desk` and build **`2026-12-02-hold5`** (or newer from desk URL), leave it running.
2. If missing, stale, or after a VPS `sip-bridge` restart left you disconnected:

```powershell
Invoke-WebRequest -Uri https://agentline.89.168.127.135.nip.io/phone/sip-bridge.py -OutFile sip-bridge.py
$env:SIP_PASSWORD = "<Tony's existing Infinix SIP password — from his store, not chat>"
python sip-bridge.py --key siprelay.key
```

3. Confirm output includes: `bridge build 2026-12-02-hold5`, `connected to the desk`, phone LAN `192.168.1.3`.
4. Windows firewall: approve UAC if prompted, or use existing rules / `--no-firewall` only if rules already exist.

### 2) Handset — Voice SIP Agent (ADB)

1. `adb devices` — phone authorized.
2. Prefer **built-in SIP (8 kHz)** if the app UI allows switching away from PJSUA2 (16 kHz `AudioRecord` failed on this model).
3. Re-apply Direct telephony + earpiece unmute **without** toggling takeover during calls:

```text
adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op provision --ei audio_method 2
adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op earpiece-mute --ez on false
adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op status
```

4. Confirm status: `sip=ready`, `audio_method=2:direct`, `earpiece_mute=off`, Shizuku connected when required.

### 3) Acceptance — close #7 only if proven

1. Open https://agentline.89.168.127.135.nip.io as **shop**.
2. Dial **03030060658**, press **Call**.
3. **Answer 03030060658** on the physical test handset and stay on **≥ 60 seconds** (talk if needed so GSM stays up).
4. On VPS (if Tony gave you `ssh -i oracle_indus ubuntu@89.168.127.135`):  
   `sudo journalctl -u sip-bridge -f` — prove `rtp from phone` passes **250**, not ~160.
5. In the browser press **Hang up**.
6. Confirm `sudo asterisk -rx 'core show channels concise'` is empty and Infinix returns idle.
7. Post a short comment on https://github.com/mafzalkalwardev/agent-line/issues/7 with timestamps (America/New_York) and one log line showing `rtp from phone` > 250. Close **#7** only if all criteria met.

## Definition of done

- [ ] Laptop bridge build number 7 or higher connected
- [ ] Handset provisioned (8 kHz path if needed) and registered
- [ ] One answered test call ≥60s, RTP >250, browser Hang up, zero channels
- [ ] #7 commented and closed only with evidence

## If blocked

- `480` after ring only: fix GSM/outbound on phone or answer the test line.
- Uplink still ~162 after answer: handset capture — stay on built-in SIP stack; do not spam VPS `fix-audio` (watchdog removed on VPS).
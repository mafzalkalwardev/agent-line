# Laptop steps Codex cannot run — #7 acceptance

Run these on Tony’s **Wi‑Fi laptop** (same LAN as Infinix `192.168.1.9`). Times are America/New_York.

## When the bridge is already healthy

If `sip-bridge.py` prints `connected to the desk`, `bridge build 2026-12-02-hold5` (or newer), and the phone shows SIP registered, **do not stop it** just to refresh files.

## When you must refresh (after VPS `sip-bridge` restart or stale build)

1. Stop the old Python window (only one bridge process).
2. In PowerShell:

```powershell
Invoke-WebRequest -Uri https://agentline.89.168.127.135.nip.io/phone/sip-bridge.py -OutFile sip-bridge.py
$env:SIP_PASSWORD = "<existing SIP password from your secure store>"
python sip-bridge.py --key siprelay.key
```

3. Expect: `bridge build 2026-12-02-hold5`, `connected to the desk`, `audio_method=2`, `earpiece_mute=off`, Shizuku connected.

4. Approve Windows firewall UAC if prompted (or use `--no-firewall` only if rules already exist).

## Voice SIP Agent on the phone (ADB via USB)

If uplink RTP still dies at ~160 packets:

1. Open Voice SIP Agent → use **built-in SIP** stack (8 kHz tap), not legacy PJSUA2 16 kHz, if the app offers a switch.
2. Or via ADB (USB debugging on):

```text
adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op provision --ei audio_method 2
adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op earpiece-mute --ez on false
adb shell am broadcast -n io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op status
```

3. Do **not** toggle takeover off/on during an active call.

## Acceptance call (human required)

1. Cursor or Tony opens shop desk: https://agentline.89.168.127.135.nip.io — agent **shop**.
2. Dial **03030060658** and press **Call**.
3. **Answer** the test phone and stay on the line **at least 60 seconds** (talk or hold — keep GSM alive).
4. On the VPS: `sudo journalctl -u sip-bridge -f` — confirm `rtp from phone` passes **250**.
5. In the browser press **Hang up**.
6. Confirm `sudo asterisk -rx 'core show channels concise'` is empty and the Infinix returns idle.

Do not place another test call if step 3 or 4 fails; fix laptop/phone first.
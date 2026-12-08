# Project status

type: web
repo: https://github.com/mafzalkalwardev/agent-line
live:

- [x] 0 intake done
- [x] 1 docs done
- [x] 2 github done
- [x] 3 issues done
- [x] 4 backend done
- [x] 5 frontend done
- [x] 6 review done
- [x] 7 media done
- [x] 8 readme done
- [x] 9 ship done
- [x] 10 closeout done

## Notes

- Folder and repo name: `agent-line`, chosen by Tony.
- One-line idea: a local multi-agent calling desk for a Pakistani ecommerce brand, with Asterisk and a 10-SIM GSM gateway.
- Build order after the docs: Asterisk queue and simulate trunk, then customers and click-to-call, then admin SIM settings, then the real gateway trunk.
- Issues: #1 register agents, #2 simulated inbound, #3 screen pop, #4 click-to-call and hunt, #5 gateway trunk. #2 is blocked by #1, then each later issue is blocked by the one before it.
- Follow-up #6 is the live two-browser trial. Docker Desktop is not installed on this PC.
- Release v0.1.0 is on GitHub. There is no public homepage. The desk runs on the office machine.
- Issues #1 through #5 are closed. #6 stays open.
- Graphify was skipped. `gsd-tools.cjs graphify build` exits because `gsd-core` has no `package.json`, and `graphify` is not on PATH.

## Live Infinix desk (2026-12-02)

### Completion milestones

1. **Call lifetime and exact desk Hang up (#7):** Asterisk's absolute call timer is disabled for connected Agent Line contexts. The current source fix keeps per-call channel identity, hangs up only that channel, and requires a successful Asterisk query before treating it as gone. Local verification passes; live acceptance is still one approved answered test call held at least 60 seconds, followed by browser Hang up, cleared call leg, and returned idle mobile leg.
2. **Handset audio source:** the latest test on Infinix X697 / Android 11 could not open Voice SIP Agent's 16 kHz call audio capture and the phone uplink stopped around 161 RTP packets. Android reserves cellular call capture permission to privileged system components. Asterisk relay/portal changes cannot fix this permission boundary; establish a supported handset audio tap or use a GSM/SIP gateway.
3. **Two-way browser audio (#8, after #7):** after phone RTP is stable, verify nonzero browser receive peak and actual far-end and microphone sound.
4. **Release closeout:** capture live proof, update issue evidence, and close only acceptance criteria proven; retain #6 for the human Docker Desktop trial. Detailed sequence: `docs/CALL_RELIABILITY_PLAN.md`.

- GitHub main: https://github.com/mafzalkalwardev/agent-line
- Portal: https://agentline.89.168.127.135.nip.io
- Open issues: #6 Docker two-browser trial (human), #7 keep Infinix up until Hang up (agent), #8 browser far-end audio (agent, blocked by #7)
- 2026-12-02: GitHub main `43749a7` removed the VPS `fix-audio` watchdog after repeated repair requests coincided with SIP/takeover flapping. Its SIP answer detection now requires a `200 OK` with SDP, so REGISTER responses do not reset in-call RTP stats. Laptop bridge release `2026-12-02-hold5` is published; do not restart the existing connected bridge during acceptance.
- The attached Infinix was previously provisioned with Shizuku, Direct telephony, and earpiece unmute. On answered call #48, phone RTP stopped around 161 packets and the 16 kHz Voice SIP Agent capture reported `Cannot create AudioRecord`. Latest call #59 only rang and returned SIP 480 after about 35 seconds without RTP; this is a separate no-answer result, not proof of an audio-path failure.
- nginx already proxies `/call-audio` to port 9093, and live logs showed the browser WebSocket joined the right call UUID. The last call’s AudioSocket peak stayed 0 after 25 frames because the phone uplink stopped around 162 RTP packets; #8 remains dependent on a working phone uplink.
- Acceptance remaining: a human at the Wi-Fi laptop and Infinix must answer the approved test call, hold ≥60 seconds, confirm phone RTP exceeds 250, use browser Hang up, and confirm the specific Asterisk call clears and the SIM returns idle. No more unattended dials until the phone path is confirmed. Keep #7 and #8 open until those proofs exist. #6 remains a human Docker Desktop trial.
- 2026-12-02 4:17pm ET: a monitored Asterisk-originated call to the approved test line connected on the cellular leg. Voice SIP Agent 0.4.3 on the Infinix X697 (Android 11/API 30), using PJSUA2 + Direct telephony, failed to create its legacy 16 kHz `AudioRecord` (`UnsupportedOperationException: Cannot create AudioRecord`), retried four times, then ended the cellular leg with `NETWORK_ERROR`. This explains the short drop; SIP registration and call setup succeeded. The Asterisk-relay RTP packets reached the phone, so the fault is handset capture, not the laptop relay.
- 2026-12-02: follow-up source changes make browser Hang up target only the exact channel tracked for the call and preserve call-active state if the Asterisk channel query fails. The removed VPS watchdog is not being reintroduced. Local checks pass; live call proof remains pending, and issue #7/#8 remain open. Detailed plan: `docs/CALL_RELIABILITY_PLAN.md`.
- 2026-12-02 6:23pm ET: answered call on Voice SIP Agent 0.4.3 / built-in stack (8 kHz) also failed on Infinix X697 / Android 11. Cellular leg answered (`1459621d`, PCMU; bridge reported both legs connected), then four `Cannot create AudioRecord` errors; app logged `audio setup failed` and ended the cellular leg with `NETWORK_ERROR` at 6:23:53.33. Phone status afterward: built-in stack, Shizuku connected, `audio_method=2:direct`, `audioReady=true`, earpiece mute off, no active call. This rules out the 16 kHz/PJSUA2-only failure. The installed app is latest 0.4.3 and Shizuku is 13.5.4. Do not repeat a call on this unchanged configuration.
- Audio-method options checked against upstream app documentation: Call redirection is Android 13+ and cannot be selected on this Android 11 device. Android's `VOICE_CALL` capture requires privileged `CAPTURE_AUDIO_OUTPUT`; ordinary app settings cannot grant it. The built-in/direct path has now failed in practice. Next viable step is a different handset/vendor combination with a verified call-audio tap or a GSM/SIP gateway. Keep #7/#8 open; browser audio work remains blocked on a stable phone media source. No more test calls on this handset/configuration pending a real device-path change.
- 2026-12-02 7:07pm ET: root cause found and a handset-side fix installed. Transsion's app-op check denies RECORD_AUDIO to the background shell helper. A patched Voice SIP Agent build now records in its own foreground-mic process using delegated shell capture permissions. Status: `ready=true sip=ready app_capture=on audio_method=2:direct tap=idle`. One answered test call is needed to prove it. See `docs/INFINIX_IN_APP_CAPTURE.md`. #7/#8 stay open.
- 2026-12-08: Laptop bridge build number 7 (`2026-12-08-build7`). Self-update compares that integer. The public `/phone` script and the Admin → Setup guide laptop link are the same file, `asterisk/sip-bridge/laptop-client.py`. `refresh-bridge.ps1` downloads that current file. Restart the laptop bridge after this deploy so the startup check runs.

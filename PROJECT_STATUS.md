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

1. **Call lifetime and desk Hang up (#7):** remove Asterisk's absolute call timers; require the API to confirm Asterisk channels are gone before the browser marks a call ended. Live acceptance is one approved answered test call held at least 60 seconds, followed by the desk Hang up action, zero Asterisk channels, and a returned idle mobile leg. Code fix is pushed as `ab9b5dd`; VPS deployment and live proof remain pending because this session's saved SSH key is rejected and its browser connector is unavailable.
2. **Two-way browser audio (#8, after #7):** observe phone RTP and nonzero browser receive peak; verify far-end sound at the desk and mic sound at the far end, then keep loading/error states working.
3. **Release closeout:** run the live checks, update issue evidence and close only criteria proven; retain #6 for the human Docker Desktop trial.

- GitHub main: https://github.com/mafzalkalwardev/agent-line
- Portal: https://agentline.89.168.127.135.nip.io
- Open issues: #6 Docker two-browser trial (human), #7 keep Infinix up until Hang up (agent), #8 browser far-end audio (agent, blocked by #7)
- 2026-12-02 3:45pm ET: pushed `da8c658` with two relay repairs: watchdog audio fixes no longer toggle takeover and are rate-limited to 30 seconds on the laptop; VPS relay handoff now ignores stale client handlers instead of letting them clear the replacement connection. Follow-up investigation found laptop reconnects leaked UDP listeners and worker threads; Windows `SO_REUSEADDR` allowed old sessions to share SIP/RTP ports and consume phone packets. Fix is being prepared in the hold5 client.
- Deployed the VPS relay fix; `sip-bridge`, `agent-line`, and Asterisk are active. Re-provisioned the attached Infinix using the existing environment secret and restored Shizuku (`CONNECTED`), takeover, Direct telephony, and earpiece unmute. Registration is timing out until the old leaked-socket laptop client is replaced.
- nginx already proxies `/call-audio` to port 9093, and live logs showed the browser WebSocket joined the right call UUID. The last call’s AudioSocket peak stayed 0 after 25 frames because the phone uplink stopped around 162 RTP packets; #8 remains dependent on a working phone uplink.
- Acceptance remaining: use approved test number `03030060658` for one answered call held ≥60s, confirm phone RTP exceeds 250 and browser peak is nonzero, and end it with desk Hang up. Keep #7 and #8 open until those proofs exist. #6 remains a human Docker Desktop trial.
- 2026-12-02 4:17pm ET: a monitored Asterisk-originated call to the approved test line connected on the cellular leg. Voice SIP Agent 0.4.3 on the Infinix X697 (Android 11/API 30), using PJSUA2 + Direct telephony, failed to create its legacy 16 kHz `AudioRecord` (`UnsupportedOperationException: Cannot create AudioRecord`), retried four times, then ended the cellular leg with `NETWORK_ERROR`. This explains the short drop; SIP registration and call setup succeeded. The Asterisk-relay RTP packets reached the phone, so the fault is handset capture, not the laptop relay.
- Switched the installed agent to its supported built-in SIP stack, which uses an 8 kHz tap, and verified it registered with Direct telephony, earpiece mute off, and Shizuku connected. A follow-up call rang but was cancelled before answer, so 8 kHz audio capture is not yet proven. Leave #7/#8 open; next acceptance call must be answered and show nonzero tap/RTP and browser audio, held to desk Hang up.


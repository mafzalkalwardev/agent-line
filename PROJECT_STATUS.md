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

- GitHub main: https://github.com/mafzalkalwardev/agent-line
- Portal: https://agentline.89.168.127.135.nip.io
- Open issues: #6 Docker two-browser trial (human), #7 keep Infinix up until Hang up (agent), #8 browser far-end audio (agent, blocked by #7)
- 2026-12-02 afternoon: laptop `192.168.1.3` is connected, Infinix registered (`audio_method=2:direct`, earpiece mute off), desk answered `SIP/2.0 200 OK`. Leave that bridge process running.
- Desk `sip-bridge.py` build `2026-12-02-hold2` clears the 0.3s SSH socket timeout and opens the Windows UDP firewall. A fresh download is safe. Do not restart the working bridge just to self-update.
- Remaining to prove: one answered call stays ≥60s (`rtp from phone` past 250) until desk Hang up, then #8 far-end browser audio.


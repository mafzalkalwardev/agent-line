# Memory

## Decisions

- 2026-12-01 — Folder name `agent-line` — Tony chose it for the portal and the PBX config.
- 2026-12-01 — Asterisk owns SIP, the queue, and media — the portal must not grow its own SIP stack.
- 2026-12-01 — One queue rings every free agent — first answer takes the call.
- 2026-12-01 — Ten SIM rows, one primary — outbound hunt takes the primary when it is idle, then the lowest other idle slot.
- 2026-12-01 — Store Pakistani numbers as `+92` and dial the gateway with a leading `0` — short codes stay as dialed, and `00` asks before originate.
- 2026-12-01 — `SESSION_SECRET`, `AMI_SECRET`, `GATEWAY_HOST`, and `GATEWAY_SIP_PASSWORD` are environment variables — they are not stored in SQLite or in git.
- 2026-12-01 — Simulate trunk is an Asterisk Local channel — the agent screens call the same originate path before and after the gateway arrives.

## Stack

- Next.js, SQLite, Asterisk in Docker, SIP.js — required by the product. Confirmed against the free-stack default in phase 4.

## Paid later

- A cloud PBX or hosted SIP trunk — the office gateway is on the LAN, and a hosted trunk would drop the ten physical SIMs.
- A hardware desk phone per agent — the browser is the endpoint the agents already share.

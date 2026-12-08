# Setup guide — source references

This file holds technical provenance for the admin Setup guide. The UI does not show these references.

## Android phone (VPS + laptop relay)

| Topic | Sources |
| --- | --- |
| Desk slot ↔ phone SIM | `asterisk/conf/extensions.conf` (`infinix-out`, `from-infinix`); `asterisk/sip-bridge/laptop-client.py` (`default-sim`) |
| Wi‑Fi / 192.168.1.x requirement | `asterisk/sip-bridge/laptop-client.py` (`lan_ip`, `open_windows_firewall`); `MEMORY.md` |
| Server Infinix SIP password | `lib/runtime.ts` (`gatewayStatus`, `syncAsteriskFiles`); `components/admin/connection-page.tsx` |
| VPS UDP relay | `asterisk/sip-bridge/server.py`; `docs/CODEX_HANDOFF.md` |
| Connection trunk mode | `lib/runtime.ts` (`saveTrunkMode`); `lib/outbound.ts` |
| SIM lines | `lib/runtime.ts` (`saveSims`); `lib/numbers.ts`; `components/admin/sim-lines-page.tsx` |
| Agents | `components/admin/agents-page.tsx`; `docs/ARCHITECTURE.md` |
| Laptop bridge | `asterisk/sip-bridge/laptop-client.py`; `docs/LAPTOP_ACCEPTANCE.md` |
| Public `/phone/sip-bridge.py` and the Setup guide laptop link | Both read `asterisk/sip-bridge/laptop-client.py`. `npm run fetch-setup-downloads` and `npm run build` also copy that file and `setup-packs/refresh-bridge.ps1` into the phone web root when it exists (`AGENTLINE_PHONE_DIR`, otherwise `/var/www/agentline-phone`). |
| Bridge identity | `BRIDGE_BUILD` is the display name. `BRIDGE_NUMBER` is the integer self-update compares. The manifest `version` for `laptop-link-py` must match `BRIDGE_BUILD`. |
| Voice SIP Agent provision | `asterisk/sip-bridge/laptop-client.py` (`adb_quote`, `adb_fix_audio`) |
| Shop APKs and laptop files | Admin → Setup guide → download buttons; `scripts/setup-downloads.manifest.json`; `npm run fetch-setup-downloads` on server (`data/setup-downloads/`, not in git) |
| Voice SIP Agent pin | v0.4.3 · package `io.github.sparkcyf.voicesipagent` (matches `laptop-client.py` ADB receiver) |
| Shizuku pin | v13.5.4 |
| WebRTC certificate | `docs/RUNBOOK.md` |
| Test call acceptance | `docs/LAPTOP_ACCEPTANCE.md`; `lib/runtime.ts` (`placeCall`, `updateCall`) |
| Media address | `lib/asterisk-files.ts` (`media_address=192.168.1.3`) |

## GSM gateway

| Topic | Sources |
| --- | --- |
| LAN placement | `docs/GSM_GATEWAY_QUICKSTART.md`; `docs/RUNBOOK.md` |
| PJSIP gateway peer | `lib/asterisk-files.ts` (`renderGateway`) |
| Docker ports | `docker-compose.yml` |
| Admin gateway save | `lib/runtime.ts` (`saveGateway`); `components/admin/connection-page.tsx` |
| Trunk mode / dial strings | `lib/runtime.ts`; `lib/outbound.ts` |
| SIM prefixes / inbound DID | `lib/asterisk-files.ts` (`renderSimRoutes`); `docs/GSM_GATEWAY_QUICKSTART.md` |
| Hunt / lines full | `lib/sim-hunt.ts`; `lib/outbound.ts` |

## Troubleshooting mappings

See prior `lib/setup-guide-content.ts` git history and the rows in `SETUP_SOURCES.md` issue tracker notes in `docs/CALL_RELIABILITY_PLAN.md` for handset audio limits on tested devices.
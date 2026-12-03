# Multi-SIM GSM gateway quick start

This is the bring-up checklist for tomorrow. Agent Line already has a generic **IP-based PJSIP gateway** mode. It expects Asterisk to reach one SIP peer on the office LAN; each Agent Line SIM slot sends `dial prefix + normalized national number` to that peer. The gateway must use its own SIM mapping to choose the radio/SIM.

**Network placement matters:** the current live Asterisk is on the VPS, while a box at the office will have a private LAN address. The VPS cannot reach a private address such as `192.168.x.x`. For the current profile, put Asterisk on the same office LAN as the box, or establish a private VPN route between office and VPS first. The current generic gateway endpoint does not register outward from the box through NAT. Do not expose unauthenticated SIP/RTP ports to the public internet.

The exact dial prefixes and inbound behavior depend on the box. If it needs a separate SIP registration/endpoint for every modem port, or proprietary API control instead of a SIP peer, this generic profile will need a small adapter before it can be called ready.

## Before connecting the box

- Put the box and Asterisk on the same trusted office LAN. Give the box a reserved/static LAN IP.
- Find the box's SIP server/peer mode, SIP port, authentication username/password, codec, and per-SIM outbound selection syntax in its manual.
- Enable SIP over UDP or TCP as the box requires; the current Asterisk peer uses the configured SIP port and supports PCMU/PCMA (G.711 u-law/a-law).
- Set the gateway's SIP destination to the Asterisk LAN IP and port. Do not expose SIP/RTP to the public internet.
- Ensure the host firewall allows SIP and the configured RTP range between the gateway and Asterisk. If Asterisk is in Docker, its compose port mappings must include those LAN ports.

## Configure Agent Line

1. Sign in as admin and open **Admin → SIM lines**.
2. Enter each active SIM's customer-facing number. Set each line's **Dial prefix** to the exact prefix the gateway manual requires to select that modem/SIM. Agent Line sends this prefix before the national destination number. Confirm whether the box expects a trailing `#`, `*`, or other terminator; do not guess.
3. Assign each configured line to its agent and mark one primary line.
4. Open **Phone connection**, select **GSM gateway**, and enter the gateway LAN IP, SIP port, peer username, and password. Save.
5. Confirm Asterisk has loaded the `gateway` endpoint and that the gateway is reachable/qualified (`pjsip show endpoint gateway`, `pjsip show aors`, and `pjsip show contacts`). The configured profile is IP-based; it does not currently register to a registrar.

## First call, then multi-SIM checks

1. Start with one configured SIM and one agent. Use the approved test line, answer it, verify the called party sees the expected SIM caller ID, then Hang up from Agent Line.
2. Confirm Asterisk returns to zero channels and the line returns to idle. Record whether two-way audio works before enabling other SIMs.
3. Test every SIM prefix individually with the approved test line. Verify the SIM used and caller ID for each test; then enable normal primary-first hunting.
4. For inbound, call each SIM from a test handset. Verify the gateway sends the called SIM number and caller ID to Asterisk, and Asterisk routes that DID to the matching configured line/agent queue.
5. Do not call customers during commissioning. Do not close #7/#8 until the live call, browser hangup, RTP, and audible two-way audio checks pass.

## Existing Infinix phone test

The attached X697 / Android 11 / Voice SIP Agent 0.4.3 currently registers to Asterisk but failed both its 16 kHz PJSUA2 and built-in 8 kHz call-audio capture. The latest failure ended the answered cellular leg after `Cannot create AudioRecord`. Do not switch to Android's Call redirection method on this phone; the app documents that mode for Android 13+. A direct GSM call from the phone's normal dialer can verify SIM/carrier service, but it does not verify the Agent Line SIP bridge. For an Agent Line bridge test, use a path whose call-audio tap works or use the GSM box.

## If the box does not match this profile

Capture only non-secret setup facts: brand/model, firmware, whether it registers to Asterisk or listens as a peer, one-SIM test dial string, per-SIM prefix/terminator, SIP transport/port, RTP range, and inbound DID format. Keep passwords in the admin form or server environment; never paste them into chat or commit them.

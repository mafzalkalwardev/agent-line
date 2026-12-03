# Agent Line Gateway

Agent Line Gateway is the Android app in `android/agentline-gateway/`. A shop phone with a SIM registers to Asterisk over the internet. The owner enters the server, a username, and a password, or scans a QR. The app installs beside Voice SIP Agent (`com.induswebagency.agentline.gateway`).

Asterisk remains the only SIP server. The laptop bridge (`asterisk/sip-bridge/laptop-client.py`) and the `infinix` endpoint stay in place. A desk line uses `PJSIP/gwNN` while that line has an enabled gateway phone. A line with no enabled phone still dials `PJSIP/infinix`.

## Install on a fresh phone, on mobile data

1. Install the debug APK from the GitHub Actions artifact `agentline-gateway-debug`, or build it with the workflow below. Install Shizuku from its GitHub releases as well. Both are sideloaded, so allow install from the browser or file manager once.
2. Open Agent Line Gateway. On the first screen, scan the desk QR, paste the `agentline://provision?...` link, or type the server, SIP port, username, and password.
3. The QR contains `host`, `port`, `username`, `transport`, and a one-time `token`. It does not contain the SIP password. The phone sends the token to `https://<host>/api/gateway/provision` and stores the password in the Android keystore.
4. Leave the phone on mobile data. It registers to Asterisk (UDP by default, or TCP/TLS when the QR says so), sends registration keepalives, and re-registers when the network changes between Wi-Fi and mobile data. The gateway service is a foreground service and starts again after reboot.
5. Complete the permission steps on the next screen. The list at the bottom of that screen is the set of taps for this phone's brand.

The phone must reach the portal on HTTPS and Asterisk on the SIP and RTP ports below. It does not need to be on the same LAN as a laptop.

### From the invite link

The admin creates the line, then `POST /api/admin/gateway-phones/<slot>/invite` and sends `url` in WhatsApp. On the phone, on mobile data:

1. Open the link. Tap **Download APK**. If Android asks, allow the browser to install unknown apps, then tap Install.
2. Install Shizuku from its GitHub releases the same way, once per phone.
3. Tap **Open in the app**, or scan the QR with the phone camera. The app calls `POST /api/gateway/provision` and registers. The page does not show the SIP password.
4. Tap **Agent Line Gateway** on the default phone app dialog.
5. Allow notifications.
6. Settings, About phone, tap Build number until Developer options unlock. Then Developer options, Wireless debugging, on. Tap **Pair device with pairing code** and leave that screen up.
7. Open Shizuku. Enter the 6-digit code and the pairing port from that screen. Turn on **Start on boot**.
8. Infinix, Tecno, or itel only: Phone Master, Auto-start, allow Agent Line Gateway. Lock the app in the recent-apps list if the phone still stops it.
9. Return to Agent Line Gateway. The status line should say SIP registered. After Shizuku connects, capture should say ok.

No laptop and no USB cable.

## Deploy checklist

Run these on the server. Do not put passwords or tokens in the shell history of a shared transcript. `gh` must already be logged in.

```sh
cd /opt/agent-line
git pull
npm ci
npm test
npm run build
docker compose up -d --build
node scripts/fetch-gateway-apk.mjs
ufw allow 443/tcp
ufw allow 5060/udp
ufw allow 5060/tcp
ufw allow 5061/tcp
ufw allow 10000:10100/udp
ufw status
```

Oracle security list, inbound, same ports: TCP 443, UDP 5060, TCP 5060, TCP 5061, UDP 10000–10100. Do not open TCP 5038 (AMI) or TCP 8088.

`ASTERISK_EXTERNAL_IP` is the Oracle public address. `PORTAL_PUBLIC_ORIGIN` is the `https://` URL written into invite links. `ASTERISK_PUBLIC_HOST` is the name on the TLS certificate (`agentline.induswebagency.com` on this server). TLS phones are invited on port 5061. UDP and TCP stay on 5060. Restart the portal process after the APK copy (`npm start` or the service manager already used on that host).

Pakistan ISP filters drop SIP payloads on UDP 5060 and TCP 5060. Gateway phones use TLS. After the portal is on this commit, on the VPS:

```sh
cd /opt/agent-line
git pull
npm ci
npm test
npm run build
docker compose up -d --build
sudo CERT_NAME=agentline.induswebagency.com bash scripts/install-asterisk-tls-cert.sh
node scripts/fetch-gateway-apk.mjs
```

Then restart the portal the same way as the previous deploy. The cert script copies the nginx Let's Encrypt files to `asterisk/keys` (mounted at `/etc/asterisk/keys`), sets `asterisk` ownership, runs `pjsip reload`, and installs a certbot deploy hook that does that again on renew. It does not print the key. In the admin Gateway phones table, switch line 3 from UDP to TLS and send the new invite. The phone must be 1.0.4 or newer so it verifies that certificate with the system trust store.

Confirm:

```sh
curl -fsS https://YOUR_PORTAL/api/gateway/app
curl -fsSI https://YOUR_PORTAL/downloads/agentline-gateway.apk
```

The manifest `sha256` must match `sha256sum data/downloads/agentline-gateway.apk`.

## What a person still taps

Android will not grant the dialer role, the wireless-debugging pairing code, or an OEM autostart switch without a person. After Shizuku is connected, the app itself grants the microphone and phone permissions, adds the battery whitelist, and starts `CaptureDelegationInstrumentation` so call audio is recorded in the app process.

| Tap | Every brand |
| --- | --- |
| Default phone app | One system dialog. Choose Agent Line Gateway. |
| Notifications | One system dialog on Android 13 and later. |
| Wireless debugging | Developer options, Wireless debugging, Pair device with pairing code. In Shizuku, enter the 6-digit code and the pairing port shown on the phone. No PC and no USB cable. |
| Shizuku start on boot | One switch inside Shizuku, once. Wireless debugging stays on. |

Brand screens that were checked:

| Brand | Extra tap |
| --- | --- |
| Transsion (Infinix, Tecno, itel) | Phone Master, Auto-start, allow Agent Line Gateway. Lock the app in the recent-apps list if the firmware still stops it. |
| Xiaomi, Redmi, POCO | Security, Autostart, allow the app. Battery saver, No restrictions. |
| Oppo, Realme, OnePlus | Apps, Auto-launch, allow the app. Battery, Don't optimize. |
| Samsung | Battery, Background usage limits, Never sleeping apps. One UI has no separate autostart list. |
| Stock / Pixel | The system battery exemption only. |

The wizard buttons open those screens when the firmware exposes them, and fall back to the app's system settings page.

## Server ports

Set `ASTERISK_EXTERNAL_IP` to the Oracle public address. Phones on mobile data use that address for SIP and RTP. Do not publish the AMI port.

Oracle security list and `ufw`, inbound from the internet:

| Port | Proto | Why |
| --- | --- | --- |
| 443 | TCP | Portal and `POST /api/gateway/provision` |
| 5060 | UDP | SIP registration and calls |
| 5060 | TCP | SIP when the phone's transport is `tcp` |
| 5061 | TCP | SIP TLS, using the certificate generated at container start |
| 10000–10100 | UDP | RTP, matching `asterisk/conf/rtp.conf` |

Leave closed: 5038 (AMI), 8088 (Asterisk HTTP). 8089 is the agent WebRTC socket and is already part of the desk; it is not required for the gateway phones.

Example:

```sh
ufw allow 443/tcp
ufw allow 5060/udp
ufw allow 5060/tcp
ufw allow 5061/tcp
ufw allow 10000:10100/udp
```

`docker-compose.yml` publishes 5060/udp, 5060/tcp, 5061/tcp, and 10000–10100/udp. AMI stays on `127.0.0.1`.

Optional environment, all non-secret:

- `PORTAL_PUBLIC_ORIGIN` — `https://host` written into the QR. Empty uses the host the admin request arrived on.
- `ASTERISK_PUBLIC_HOST` — SIP host when it differs from the portal host.
- `ASTERISK_SIP_PORT` — defaults to 5060.
- `ASTERISK_TLS_VERIFY` — set to `1` only after the phone trusts the server certificate. Otherwise the redeem response tells the app not to verify the runtime self-signed certificate.

## Admin: Gateway phones

A shop admin creates these accounts from the desk. No SSH and no Asterisk CLI. Every create, rotate, disable, enable, and delete rewrites gitignored `asterisk/generated/pjsip_gateway.conf` and runs `pjsip reload` (AMI `Command` when the manager connection is up, and the same reload on the Asterisk CLI). The laptop `infinix` endpoint is left in that file. An enabled phone is dialed for its SIM line. A line with no enabled phone stays on the laptop path.

Admin routes need the existing session cookie. Passwords are returned only from create and rotate. They are not in the list, the QR, or the server log.

The phone object used by the table:

```json
{
  "slot": 2,
  "username": "gw02",
  "transport": "udp",
  "enabled": true,
  "activated": false,
  "passwordSet": true,
  "tokenExpiresAt": null,
  "registration": "unregistered",
  "address": null,
  "lastSeen": null,
  "simNumber": "+923001112233"
}
```

`registration` is `registered` or `unregistered`, from `pjsip show contacts`. `address` is the current contact IP. `lastSeen` is the later of the last Asterisk contact and the phone's own health report, and it stays after the phone drops. `summary` is the phone's health: `ok`, `capture_degraded`, `sip_down`, `offline` (no report for 3 minutes), or `unknown` (no report yet). `reportedAt` is when that report arrived, or `null`. `activated` is true after the Gateway app redeems a token. `simNumber` is the portal SIM for that line, or `""`.

### `GET /api/admin/gateway-phones`

The table. No passwords.

```json
{
  "phones": [
    {
      "slot": 2,
      "username": "gw02",
      "registration": "registered",
      "address": "203.0.113.8",
      "lastSeen": "2026-12-03T12:05:00.000Z",
      "summary": "capture_degraded",
      "reportedAt": "2026-12-03T12:05:00.000Z",
      "simNumber": "+923001112233"
    }
  ]
}
```

### `POST /api/gateway/health`

Phone only. No admin session. The app posts this about every 60 seconds while the gateway service is running, and within about 5 seconds after Shizuku, capture, dialer, Doze, SIP, network, or SIM state changes. Offline reports are queued on the phone (3 newest) and retried.

Body, at most 80,000 bytes. The portal stops reading once the body passes that cap, including when `Content-Length` is missing. More than 80 posts from one `gwNN` username in 10 minutes returns `429`. Usernames that are not `gwNN` are not tracked. A single client address is also limited, and idle rate-limit entries expire.

```json
{
  "username": "gw03",
  "password": "the phone SIP password",
  "report": {
    "appVersion": "1.0.2",
    "versionCode": 11,
    "android": "11",
    "manufacturer": "INFINIX",
    "model": "X697",
    "shizuku": "ERROR",
    "shizukuError": "UserService bind timed out. Tap Retry Shizuku.",
    "capture": false,
    "dialer": true,
    "dozeAllowlisted": false,
    "sipRegistered": true,
    "sipReason": "registered",
    "network": "mobile",
    "batteryLevel": 72,
    "ignoringBatteryOptimizations": true,
    "powerSave": false,
    "sims": [{ "slot": 0, "carrier": "Zong" }, { "slot": 1, "carrier": "Zong" }],
    "logs": ["12:01:02 capture watchdog: privileged helper down and capture off"]
  }
}
```

`shizuku` is `STOPPED`, `SHIZUKU_NOT_RUNNING`, `PERMISSION_REQUIRED`, `PERMISSION_DENIED`, `BINDING`, `CONNECTED`, or `ERROR`. `network` is `wifi`, `mobile`, `other`, or `none`. `dozeAllowlisted`, `batteryLevel`, `ignoringBatteryOptimizations`, and `powerSave` are `null` until the phone can read them. `logs` is the newest 200 in-app lines, each cut to 240 characters.

The password is checked against that phone's SIP password and then discarded. A wrong password, a disabled phone, or an unknown username is `401` `{ "error": "invalid", "message": "That phone sign-in failed." }`. The portal also drops any report field whose name contains `password`, `token`, `secret`, or `authorization`, and drops any log line that contains the password or a `password=`, `token=`, `secret=`, or `authorization=` assignment. Do not render the password. Do not add it to a query string.

`200`:

```json
{ "ok": true, "commands": ["retry_shizuku"] }
```

`commands` is the safe actions queued for this phone since the previous report. Each is delivered once. The phone runs them and, for `report`, sends another report on its next cycle. Allowed values only:

| Command | What the phone does |
| --- | --- |
| `report` | Send another health report within a few seconds |
| `retry_shizuku` | Unbind and bind the Shizuku helper again |
| `reregister_sip` | Register the SIP account again |

`413` when the body is over the size cap. `429` when the phone is posting too often.

### `GET /api/admin/gateway-phones/:slot/health`

Admin session. Latest report plus a short history (newest first, at most 50). History rows are summaries, not the log tail. `latest` is the stored report and does not include the SIP password.

```json
{
  "slot": 3,
  "username": "gw03",
  "summary": "capture_degraded",
  "reportedAt": "2026-12-03T12:05:00.000Z",
  "latest": { "appVersion": "1.0.2", "versionCode": 11, "sipRegistered": true, "shizuku": "ERROR", "capture": false, "logs": [] },
  "history": [
    { "reportedAt": "2026-12-03T12:05:00.000Z", "summary": "capture_degraded" },
    { "reportedAt": "2026-12-03T12:04:00.000Z", "summary": "ok" }
  ]
}
```

`404` when that line has no gateway phone. `summary` becomes `offline` when `reportedAt` is older than 3 minutes, and `unknown` when the phone has never reported.

### `POST /api/admin/gateway-phones/:slot/commands`

Admin session. Queue one safe command for the phone's next health report. Body:

```json
{ "command": "retry_shizuku" }
```

`command` is `report`, `retry_shizuku`, or `reregister_sip`. Anything else is `400`.

`201`:

```json
{ "id": 4, "command": "retry_shizuku" }
```

`404` when the line has no phone. `409` when that phone already has 5 commands waiting. The command is not a shell command and cannot reboot the phone, change the password, or place a call.

### `POST /api/admin/gateway-phones`

Add phone. Body `{ "slot": 2, "transport": "udp" }`. `slot` is an integer 1–10. `transport` is optional (`udp`, `tcp`, or `tls`; default `udp`). The username is `gw` plus the slot (`gw02`). The password is random and is in this response only.

`201`:

```json
{
  "phone": { "slot": 2, "username": "gw02", "transport": "udp", "enabled": true, "registration": "unregistered", "passwordSet": true },
  "password": "shown-once"
}
```

`409` if that line already has a phone. Show `password` in a dialog the admin can copy once, then drop it from UI state.

### `POST /api/admin/gateway-phones/:slot/password`

Rotate. No body. `200`:

```json
{ "slot": 2, "username": "gw02", "password": "shown-once" }
```

Any unused QR for that line stops working. Asterisk reloads with the new password. `404` if the line has no phone.

### `POST /api/admin/gateway-phones/:slot/disable`

Stops registration and outbound use. The row stays, so the table can show it and offer Enable. `200` `{ "phone": { "slot": 2, "enabled": false, "registration": "unregistered" } }`.

### `POST /api/admin/gateway-phones/:slot/enable`

Puts the phone back into the generated PJSIP file and reloads. `200` `{ "phone": { ... } }`.

### `DELETE /api/admin/gateway-phones/:slot`

Deletes the account. The desk line falls back to the laptop path. `200` `{ "ok": true }`. `404` if it was already gone.

### `GET /api/gateway/app`

Public. No session. Tells the desk whether the APK is on this server.

```json
{
  "ready": true,
  "version": "1.0.0",
  "versionCode": 9,
  "sha256": "hex",
  "size": 40034143,
  "filename": "agentline-gateway.apk",
  "downloadPath": "/downloads/agentline-gateway.apk"
}
```

`ready` is false until `node scripts/fetch-gateway-apk.mjs` has copied a CI artifact into `data/downloads/` and the file matches `sha256`. The bytes are `GET /downloads/agentline-gateway.apk`.

### `POST /api/admin/gateway-phones/:slot/invite`

Copy invite link. No body. Creates a public URL the admin can send in WhatsApp. `201`:

```json
{
  "slot": 2,
  "username": "gw02",
  "expiresAt": "2026-12-04T12:00:00.000Z",
  "path": "/g/<token>",
  "url": "https://agentline.example/g/<token>"
}
```

Copy `url`. It does not contain the SIP password. The link stays valid for 24 hours, until `DELETE` below, or until the app finishes setup. Opening it does not burn it, so a WhatsApp preview is safe.

`GET /g/<token>` is a plain HTML page, not a React screen. It has a Download APK button, the install taps, and an Open in the app link plus a QR code. The QR is `agentline://provision?...`. The app still trades that token at `POST /api/gateway/provision`. The page never shows the SIP password.

### `DELETE /api/admin/gateway-phones/:slot/invite`

Revokes the current link and the unused setup QR. `200` `{ "revoked": true }`.

### `POST /api/admin/gateway-phones/:slot/provision`

QR for the Gateway app. Body `{ "transport": "udp" }` is optional. Does not return the SIP password.

`201`:

```json
{
  "slot": 2,
  "username": "gw02",
  "transport": "udp",
  "host": "agentline.example",
  "port": 5060,
  "expiresAt": "2026-12-03T12:30:00.000Z",
  "token": "one-time-token",
  "uri": "agentline://provision?host=agentline.example&port=5060&username=gw02&transport=udp&token=one-time-token",
  "qrPayload": "agentline://provision?host=agentline.example&port=5060&username=gw02&transport=udp&token=one-time-token"
}
```

Render the QR from `qrPayload` (the same string as `uri`). The token expires in 30 minutes and works once. `409` if the line is disabled. `404` if it was not created.

Suggested page: a table of `phones`, an Add phone button that posts a free slot and shows `password` once, a QR button per row, and row actions for rotate, disable, and delete.

### `POST /api/gateway/provision`

No session. Body `{ "token": "<one-time token>" }`.

Success:

```json
{
  "username": "gw01",
  "password": "<sip password>",
  "host": "agentline.example",
  "port": 5060,
  "transport": "udp",
  "slot": 1,
  "lineLabel": "Line 1",
  "simNumber": "+92300...",
  "tlsVerify": false
}
```

The password is returned only here. A second request with the same token is `400` with `That provisioning link is not valid.` Too many failed attempts from one address are `429`.

## PJSIP accounts

| Username | Desk line | Context |
| --- | --- | --- |
| `gw01` … `gw10` | SIM slots 1–10 | `from-gw` inbound, `gw-out` outbound |
| `infinix` | Laptop bridge, unchanged | `from-infinix` / `infinix-out` |

Outbound to a gateway phone sends `X-VSA-Dial` and `X-VSA-SIMSLOT: 0`. Each phone uses its own SIM. Media for an answered call runs `AudioSocket` on that phone's channel, the same shape as `infinix-media`.

## Build

The workflow `.github/workflows/android-gateway.yml` runs the JVM tests (provisioning parser and capture watchdog) and uploads a debug APK, signed with the Android debug key. A release signing key is read from Gradle properties on a machine (`vsa.signing.*`) and is never committed.

Local tests that do not need the Android SDK or the pjsua2 native build:

```sh
cd android/agentline-gateway
./gradlew :agentline:test
```

The APK job also compiles pjsua2 for `arm64-v8a`. That step downloads pjproject, OpenSSL, and Opus and needs the Android NDK.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| SIP stays down | Confirm 5060/udp is open, `ASTERISK_EXTERNAL_IP` is the public address, and `pjsip show contacts` lists `gwNN`. On the phone, the status line should say registered. Switching Wi-Fi and mobile data should re-register within a minute. Shizuku does not have to be connected for registration. Capture can stay degraded and the line can still ring. |
| Health stays on BINDING | Shizuku is running, but its helper never called back. Version 1.0.1 and later time that out after 12 seconds and show Retry Shizuku. Tap it, or queue `retry_shizuku` from `POST /api/admin/gateway-phones/<slot>/commands`. In the Shizuku app, allow Agent Line Gateway. On Infinix, Wireless debugging must stay on. |
| The desk cannot see the phone | Version 1.0.2 posts `POST /api/gateway/health` about once a minute. `GET /api/admin/gateway-phones/<slot>/health` shows the last report. `summary: offline` means nothing arrived for 3 minutes. |
| `app_capture=off` or calls drop about 3 seconds after answer | Transsion only records while this app holds the microphone. The watchdog restarts the capture delegation when Shizuku is up and no call is active. If the helper is down, open Shizuku and start it from Wireless debugging. The status card should return to `Capture ok`. |
| `Cannot create AudioRecord` | The tap is running in the shell instead of the app. Start the capture delegation from the permissions screen after Shizuku connects. Do not use the upstream package for this phone. |
| QR says the link is not valid | The token was used or it expired. Issue a new one from `POST /api/admin/gateway-phones/<slot>/provision`. |
| Phone cannot fetch the password | The portal URL in the QR must be HTTPS. A cleartext link is rejected. |
| One line still rings the laptop | That slot has no enabled gateway phone. Create or enable it from `GET /api/admin/gateway-phones`, then confirm `pjsip show contacts` lists `gwNN`. |
| Desktop Hang up leaves the gateway phone up | The channel should be `PJSIP/gwNN` in context `gw-media`. `core show channels concise` during a call shows whether the dialplan took `gw-out`. |
| TLS registration fails | Use `udp` until TCP 5061 is open. The container certificate is self-signed. Leave `ASTERISK_TLS_VERIFY` unset so the app does not require a public CA. |
| OEM kills the app overnight | Use the brand autostart tap above, and confirm Shizuku start-on-boot is on. The foreground notification should still be visible. |

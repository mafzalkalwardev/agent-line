# Run

## Requirements

- Windows, macOS, or Linux on the office machine.
- Node.js 22 or newer.
- Docker, with the published ports free: `8088`, `8089`, `5038`, `5060/udp`, and RTP `10000-10100/udp`.
- A Chromium browser for each agent. Two windows are enough for the acceptance trial.
- The GSM gateway must be connected and configured before calls can be placed.

## Setup

1. Copy `.env.example` to `.env`.
2. Set `SESSION_SECRET`, `AMI_SECRET`, and `ADMIN_PASSWORD` to long random values.
3. Set `ASTERISK_EXTERNAL_IP` to `127.0.0.1` for a trial on this PC, or to this PC’s LAN address when agents use other computers.
4. Leave `GATEWAY_HOST` and `GATEWAY_SIP_PASSWORD` empty until the gateway arrives.
5. `npm install`
6. `docker compose up -d --build`
7. Open `https://127.0.0.1:8089/httpstatus` once and accept the local certificate so the browser will open the WebSocket.

## Develop

`npm run dev` starts the portal at `http://127.0.0.1:3000`. Sign in with the admin credentials, then create real agent accounts from **Admin → Agents**.

The ten SIM slots start blank. Enter the real SIM numbers and gateway dial prefixes in **Admin → SIM lines**, then configure the actual GSM gateway or Infinix phone in **Admin → Phone connection**. Create agents and assign configured lines before calling. The simulator remains available to automated development tests only and is not an operator call route.

First boot creates ten empty SIM slots, with slot 1 marked primary; it does not invent line numbers or agent accounts. Docker Desktop has to be installed and running before a browser can register. Without it the desk still saves customers and selects a SIM, and the call ends as not reachable.

## Test

`npm test` runs number formatting, primary-SIM hunt, and customer lookup.

## Build

`npm run build` then `npm start`. Asterisk stays in Docker. The portal is still one process.

## Deploy

Keep Agent Line on the office machine that can route to the GSM gateway. A free public host cannot open that LAN trunk, and publishing the PBX would expose SIP to the internet.

Unpaid next step: none. Run Docker and `npm start` on the office PC. When the gateway arrives, set `GATEWAY_HOST`, `GATEWAY_PORT`, `GATEWAY_USERNAME`, and `GATEWAY_SIP_PASSWORD` in `.env`, set each SIM’s dial prefix to the prefix that gateway uses for that slot, switch trunk mode to `gateway`, and restart Asterisk. Do not put those values in git.

For a multi-SIM GSM box, follow [`GSM_GATEWAY_QUICKSTART.md`](./GSM_GATEWAY_QUICKSTART.md). The generic profile assumes one IP-based SIP peer with per-SIM selection through the dial prefix; confirm the box's exact SIP mode and dial string before switching the live route.

## Environment

See `.env.example`.

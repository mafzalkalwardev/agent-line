# Run

## Requirements

- Windows, macOS, or Linux on the office machine.
- Node.js 22 or newer.
- Docker, with the published ports free: `8088`, `8089`, `5038`, `5060/udp`, and RTP `10000-10100/udp`.
- A Chromium browser for each agent. Two windows are enough for the acceptance trial.
- The GSM gateway is optional. Leave the trunk in simulate until it is on the LAN.

## Setup

1. Copy `.env.example` to `.env`.
2. Set `SESSION_SECRET`, `AMI_SECRET`, and `ADMIN_PASSWORD` to long random values.
3. Set `ASTERISK_EXTERNAL_IP` to `127.0.0.1` for a trial on this PC, or to this PC’s LAN address when agents use other computers.
4. Leave `GATEWAY_HOST` and `GATEWAY_SIP_PASSWORD` empty until the gateway arrives.
5. Set `DEMO_AGENT_PASSWORD` if you want `agent1` and `agent2` created on first boot.
6. `npm install`
7. `docker compose up -d --build`
8. Open `https://127.0.0.1:8089/httpstatus` once and accept the local certificate so the browser will open the WebSocket.

## Develop

`npm run dev` starts the portal at `http://127.0.0.1:3000`. Sign in as the admin, or as `agent1` and `agent2` when the demo password is set. Use two browsers or two profiles so both agents can register.

The admin page can place one simulated inbound call on a chosen SIM. Both free agents ring. The first answer shows the customer docket. The other agent sees that channel busy. Hang up returns the lamp to idle.

The first boot stores ten sample numbers, `+923000000001` through `+923000000010`, with slot 1 primary. Replace them with the real SIM numbers before the gateway goes live. Docker Desktop has to be installed and running before a browser can register. Without it the desk still saves customers and selects a SIM, and the call ends as not reachable.

## Test

`npm test` runs number formatting, primary-SIM hunt, and customer lookup.

## Build

`npm run build` then `npm start`. Asterisk stays in Docker. The portal is still one process.

## Deploy

Keep Agent Line on the office machine that can route to the GSM gateway. A free public host cannot open that LAN trunk, and publishing the PBX would expose SIP to the internet.

Unpaid next step: none. Run Docker and `npm start` on the office PC. When the gateway arrives, set `GATEWAY_HOST`, `GATEWAY_PORT`, `GATEWAY_USERNAME`, and `GATEWAY_SIP_PASSWORD` in `.env`, set each SIM’s dial prefix to the prefix that gateway uses for that slot, switch trunk mode to `gateway`, and restart Asterisk. Do not put those values in git.

## Environment

See `.env.example`.

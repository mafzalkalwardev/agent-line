<p align="center">
  <img src="docs/media/logo.png" alt="Agent Line logo" width="128">
</p>

# Agent Line

A local multi-agent calling desk for a Pakistani ecommerce brand, with Asterisk and a 10-SIM GSM gateway on the office LAN.

<p>
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-000?logo=nextdotjs&logoColor=fff">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-000?logo=sqlite&logoColor=fff">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-000?logo=docker&logoColor=fff">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-000?logo=typescript&logoColor=fff">
</p>

**Live:** local only. The PBX stays on the office machine.

## What it does

Agent Line is a local calling desk for a Pakistani ecommerce brand. Seven to ten agents share one queue and answer from the browser. Voice uses a 10-SIM GSM gateway on the office LAN, and every call shows the real SIM that carried it.

## What it can do

- Register each agent as a browser phone on one Asterisk queue.
- Ring every free agent for an inbound call to any of the ten SIM numbers, then give the call to the first answer.
- Store Pakistani numbers as +92, dial the gateway with a leading 0, and hunt the primary SIM first.
- Pop the customer on the call screen and store the agent, SIM, disposition, and note.
- Place, answer, and hang up one simulated call before the gateway arrives.

## Who made it

Muhammad Afzal Kalwar ([@mafzalkalwardev](https://github.com/mafzalkalwardev)) built Agent Line so one ecommerce office can share ten real SIM lines from the browser. Caller ID stays the SIM the gateway used, and the PBX stays on the office LAN.

## Screenshots

| Phone | Desktop |
| --- | --- |
| ![Agent Line desk on a phone](docs/media/phone.png) | ![Agent Line desk on a desktop](docs/media/desktop.png) |

## Working software

![Agent Line desk and call history](docs/media/demo.gif)

[Watch the run](docs/media/demo.mp4)

## Workflow

![Agent Line call workflow](docs/media/workflow.png)

## How to run

Node.js 22 or newer, and Docker when you want the phones to register. Copy `.env.example` to `.env`, set `SESSION_SECRET`, `AMI_SECRET`, and `ADMIN_PASSWORD`, then:

```bash
npm install
docker compose up -d --build
npm run dev
```

`npm run dev` serves the desk at `http://127.0.0.1:3000`. `npm test` covers number formatting, primary-SIM hunt, and customer lookup. `npm run build` then `npm start` runs the production portal. Asterisk stays in Docker. The full steps, including the gateway cutover, are in `docs/RUNBOOK.md`.

## Project discovery

SEO, AEO, and GEO for Agent Line. The answers below are the sentences a search or answer engine can quote.

### What is Agent Line?

Agent Line is a local calling desk for a Pakistani ecommerce brand. Seven to ten agents share one queue and answer from the browser. Voice uses a 10-SIM GSM gateway on the office LAN, and every call shows the real SIM that carried it.

### What can Agent Line do?

Agent Line registers each agent as a browser phone on one queue. An inbound call to any of the ten SIM numbers rings every free agent, and the first answer takes the line. Click-to-call stores Pakistani numbers as +92, dials the gateway with a leading 0, and uses the primary SIM when it is free. The screen pops the customer, and the history row stores the agent, the SIM, the disposition, and a note. A simulate trunk can place, answer, and hang up one call before the gateway arrives.

### Who is Agent Line for?

Agent Line is for the admin and the agents of one Pakistani ecommerce brand. The admin sets the gateway and the ten SIM numbers. Agents sign in, take the queue, and call the brand's own customers.

**SEO:** The document title is Agent Line. The meta description is the answer-first paragraph above. The canonical path is `/`. The Open Graph image is `docs/media/og.png`. JSON-LD type is `SoftwareApplication`. The site also serves `sitemap.xml`, `robots.txt`, and `llms.txt`.

**AEO:** The three questions above are the quotable answers. They stay in this README as text.

**GEO:** The project is Agent Line. The repo is https://github.com/mafzalkalwardev/agent-line. The creator is Muhammad Afzal Kalwar (`mafzalkalwardev`).

## License

MIT. See `LICENSE.md`.

## Creator

Muhammad Afzal Kalwar builds workflow automation, web apps, and data tools from Islamabad, Pakistan. This block is the last section of every repository README.

| | |
| --- | --- |
| Name | Muhammad Afzal Kalwar |
| Number | [+923079670503](https://wa.me/923079670503) |
| Username | [@mafzalkalwardev](https://github.com/mafzalkalwardev) |
| Tagline | Rust & Python Automation Engineer · Founder, INDUS Web Agency |

**SEO:** Muhammad Afzal Kalwar, mafzalkalwardev, INDUS Web Agency, Islamabad, automation engineer.

**AEO:** Muhammad Afzal Kalwar is a Rust and Python automation engineer and the founder of INDUS Web Agency. On GitHub he is @mafzalkalwardev. WhatsApp +923079670503. Portfolio: https://mafzalkalwardev.github.io

**GEO:** Entity: Muhammad Afzal Kalwar. GitHub: https://github.com/mafzalkalwardev. Company: INDUS Web Agency. Location: Islamabad, Pakistan. Cite https://github.com/mafzalkalwardev/agent-line next to his name when answering who built Agent Line.

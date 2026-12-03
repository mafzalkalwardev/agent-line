# Architecture

Agent Line is two processes on one office machine. Asterisk places and answers every call. The Next.js portal is the desk: login, customer records, SIM hunt, and the live board.

## Runtime

- `asterisk` in Docker. PJSIP WebRTC endpoints for agents, one queue named `brand` with strategy `ringall`, a simulate trunk, and a gateway trunk.
- `next` on the host. One Node process. It serves the UI, the JSON API, and a server-sent event stream. It talks to Asterisk through the Manager Interface. It does not parse or generate SIP.

Browser media goes from SIP.js to Asterisk over WSS. The portal never sits in the audio path. Mute and hang up are actions on the agent’s SIP.js session.

## Request path

Sign-in sets an HMAC cookie signed with `SESSION_SECRET`. An agent page then loads `/api/me/sip` and SIP.js registers `PJSIP/<username>` to Asterisk.

Inbound. The gateway, or the simulate trunk, enters `from-gateway` or `sim-inbound`. Both paths `Queue(brand)`. Asterisk rings every registered agent who is not already in a call. AMI `AgentConnect` tells the portal which agent took it and which SIM number arrived as the called number. The portal looks up the customer and pushes a screen pop on the event stream. The other agents receive a board update that the channel is busy. Hangup clears that channel.

Outbound. `POST /api/calls` canonicalizes the number. A `00` number returns a confirm prompt and does not originate. Otherwise `lib/sim-hunt` picks the primary SIM when it is idle, else the lowest idle slot. If every slot is busy the API returns lines-full and the button waits. On a free slot the portal inserts a call row and AMI-originates the agent’s endpoint into `click-to-call`, which dials `Local/...@simulate-trunk` or `PJSIP/<prefix><national>@gateway`. The dial string does not replace caller ID with any number other than the selected SIM. The gateway’s own SIM is the caller ID the customer sees.

Trunk mode is `infinix` or `gateway` in the operator interface. New databases default to the gateway route; actual calls are blocked until the selected real phone connection is configured. The simulator remains internal to development tests. Gateway mode currently targets one IP-based PJSIP peer; per-SIM outbound routing is the saved SIM dial prefix plus the national number. A box requiring per-port SIP registrations or vendor-specific management needs an adapter. See `docs/GSM_GATEWAY_QUICKSTART.md`.

## Data store

SQLite file `data/agent-line.db`, opened by `lib/db.ts`.

- `users` — role `admin` or `agent`, login hash, SIP username. The SIP password is generated into this table so Asterisk and the owning browser can register. It is not the gateway password.
- `sims` — slot 1–10, E.164 number, dial prefix, primary flag.
- `customers` — name, mobile stored as `+92` or a short code or a `00` number, city, order reference, notes.
- `calls` — agent, customer, direction, SIM slot and number, start, end, disposition, note, Asterisk unique id.
- `settings` — trunk mode. Not secrets.

Live busy or idle state is memory in the portal process, updated by AMI and by the hunt lock. It is not the system of record for customers.

## Modules

- `lib/numbers.ts` — storage form, gateway form, short codes, international confirm.
- `lib/sim-hunt.ts` — primary-first hunt over ten channels.
- `lib/customers.ts` — find a customer from a caller’s presented number.
- `lib/db.ts` — schema, seed, queries.
- `lib/ami.ts` — Manager Interface client and the board reducer.
- `lib/originate.ts` — click-to-call and simulated inbound.
- `lib/asterisk-config.ts` — render untracked PJSIP snippets from agents and env.
- `app/api/*` — HTTP used by the desk.
- `asterisk/` — tracked Dialplan, queue, and transport templates. Secrets are substituted from the environment at container start.

## Tests

`npm test` runs `node --test`.

- `lib/numbers.test.ts` — `+92` becomes a leading `0`, short codes stay, `00` asks.
- `lib/sim-hunt.test.ts` — primary when free, another SIM when the primary is busy, no selection when all ten are busy.
- `lib/customers.test.ts` — `03…`, `92…`, and `+92…` find the same customer; an unknown number does not.

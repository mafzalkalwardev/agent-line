# PRD — agent-line

## Problem

A Pakistani ecommerce brand answers and places customer calls from one office. Seven to ten agents share the work. The voice path is a 10-SIM GSM gateway on the office LAN, bought separately. Each SIM is one channel and one real mobile number. The brand needs a queue, a browser phone, a customer card, and a record of which SIM carried each call. Caller ID is the SIM the gateway used. The desk must be usable before that gateway arrives.

## Users

- Admin. Configures the gateway address, the ten SIM numbers, the primary SIM, and agent accounts.
- Agent. Signs in, takes queue calls, click-to-calls a customer, and writes a note.
- Customer. Stored and dialed as a person the brand already sells to. Not a user of this portal.

## Stories

- As an admin, I want to enter the ten SIM numbers and mark one as primary, so outbound calls leave from the brand number when that SIM is free.
- As an admin, I want to set the gateway host in the environment and see that the trunk is configured, so the password never lands in git.
- As an admin, I want to create agent accounts, so each person can sign in on a browser.
- As an agent, I want my browser to register as a phone, so I can hear the caller without a desk handset.
- As an agent, I want a simulated inbound call to ring every free agent, so the desk works before the gateway is installed.
- As an agent, I want the first answer to take the call, so the other agents see that channel go busy.
- As an agent, I want hang up to free the channel, so the line can take the next customer.
- As an agent, I want a screen pop for a known mobile, so the name, city, and order reference are on screen while I talk.
- As an agent, I want to save an unknown number from the call screen, so the next call finds that customer.
- As an agent, I want to click-to-call a stored customer, so the history row records the SIM the hunt selected.
- As an agent, I want the button to wait when all ten channels are busy, so it tells me the lines are full instead of placing the call.
- As an agent, I want mute, hang up, and a disposition, so I can finish a call with answered, no answer, callback, or order confirmed.
- As an admin, I want the real gateway trunk to replace the simulate trunk, so agent screens stay the same when the hardware arrives.

## Non-goals

- A SIP stack inside the portal. Asterisk owns the calls.
- WhatsApp, SMS blasts, and predictive or auto-dial campaigns.
- The existing PTCL desktop dialer.
- Caller-ID replacement or spoofing. The number the customer sees is the SIM the gateway used.
- A driver for one gateway brand. The trunk is host, port, username, password, and ten numbered channels.
- International dialing without an explicit confirm. A number that starts with `00` asks first.

## Success

Two browsers can register as two agents. A simulated inbound call rings both, one answer makes the other side busy, and hang up frees the channel. Click-to-call writes history with the SIM it selected. When the primary SIM is busy, the next outbound call selects another SIM and shows that number. A Pakistani `+92` number is sent to the gateway with a leading `0`. Gateway host, SIP password, and session secrets stay in environment variables and out of git. `npm test` covers number formatting, primary-SIM hunt, and customer lookup.

## Constraints

Free tools only unless a paid tool is listed under Paid later.

The portal is one Node process on the same machine as Asterisk. SQLite is the only database. Customers are saved as `+92`. Short codes are stored and dialed unchanged. The SIMs belong to this business and are used to call its own customers.

## Acceptance criteria

- [ ] Two browsers can register as two agents.
- [ ] A simulated inbound call rings both agents.
- [ ] The first answer takes the call, and the other agent sees the channel as busy.
- [ ] Hang up frees that channel.
- [ ] Mute and hang up work on the browser phone.
- [ ] Click-to-call writes history with the agent, customer, direction, SIM used, start, end, disposition, and note.
- [ ] With the primary SIM marked busy, the next outbound call selects another free SIM and shows that number.
- [ ] A Pakistani `+92` number is dialed with a leading `0`.
- [ ] Short codes are left unchanged.
- [ ] An international `00` number asks before it dials.
- [ ] Inbound calls to any of the ten numbers enter the same queue, and the call screen shows which number was used.
- [ ] Screen pop finds a customer by the caller’s number. An unknown number can be saved from the call screen.
- [ ] The live board shows ten channels, each SIM number, idle or busy, and which agent is on it.
- [ ] When all ten channels are busy, click-to-call waits and says the lines are full.
- [ ] Gateway host, SIP password, and session secrets are read from environment variables and are not in git.
- [ ] `npm test` covers number formatting, primary-SIM hunt, and customer lookup.
- [ ] Switching from the simulate trunk to the gateway trunk does not change the agent screens.

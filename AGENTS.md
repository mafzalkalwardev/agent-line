# Agents

# Project
Web dialer (Asterisk, SIM lines) with separate Admin and User logins.

# Rules
- Frontend work must not change telephony logic, API contracts, database or auth.
- Use the existing stack. Ask before adding a dependency.
- Reuse shared components and design tokens. No one-off colors or sizes.
- Run the build, lint and tests after each phase.
- Never place real calls while testing. Use mock data.

- Read `PROJECT_STATUS.md` and `MEMORY.md` before editing.
- Frontend redesign: see `REDESIGN.md` and `.agents/skills/frontend-redesign/SKILL.md`.
- Query graphify before a broad file search, once `.planning/graphs/graph.json` exists.
- Keep the theme in `DESIGN.md`. Change it only when the user asks.
- Prefer the free stack recorded in `MEMORY.md`.
- Docs: `PRD.md`, `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `SECURITY.md`.
- Asterisk owns every call. Do not add a SIP stack, WhatsApp, SMS blasts, predictive dialing, or caller-ID replacement.
- Gateway host, gateway SIP password, and session secrets stay in environment variables and out of git.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. See `docs/agents/domain.md`.


<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

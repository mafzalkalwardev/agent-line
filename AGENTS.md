# Agents

- Read `PROJECT_STATUS.md` and `MEMORY.md` before editing.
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


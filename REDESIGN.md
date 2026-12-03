# Agent Line — frontend redesign plan

**Status:** Implemented on `main` (Phases 0–7). Verify screenshots on 390 / 1366 / 1920 before closing redesign work.

**Constraints (from product rules):**

- Do not change telephony logic, API contracts, database schema, or auth.
- Keep the existing stack (Next.js App Router, React, CSS tokens in `globals.css`, Framer Motion, GSAP on login).
- Ask before adding npm dependencies.
- Reuse shared components and design tokens; avoid one-off colors/sizes.
- After each phase: `npm run lint`, `npm test`, `npm run build`.
- Do not place real calls while testing; use mock channel/call data and dev-only flows.

**Reference:** `DESIGN.md` (PBX console metaphor), `.agents/skills/frontend-redesign/SKILL.md` (to be added at kickoff), attached agent screenshot (dark desk, “0 of 0 lines”, misleading “Line in use”).

---

## 1. Current frontend inventory

### Stack

| Layer | Choice |
|--------|--------|
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Single global stylesheet `app/globals.css` + CSS variables (light/dark via `data-theme`) |
| Fonts | IBM Plex Sans (`next/font/google`) |
| Motion | Framer Motion (`desk.tsx`, `sim-lamp.tsx`), GSAP (`login-screen.tsx`) |
| Data fetching | `fetch` wrapper `components/api.ts` (JSON + session cookie) |
| Realtime | **SSE** `GET /api/events` (not WebSocket); fallback/poll `GET /api/channels` |
| In-call audio | **WebSocket** `ws(s):///call-audio?call=<uuid>` via `use-call-audio.ts` |
| Telephony browser | `use-phone.ts` is a **stub** (no SIP.js registration in UI) — calls are server-originated via Asterisk |

**No** component library (no shadcn). **No** React Query. **No** toast/modal primitives.

### Routes

| Route | File | Who uses it |
|-------|------|-------------|
| `/` | `app/page.tsx` → `components/desk.tsx` | Agents (primary); admins see a short “open admin” panel |
| `/admin` | `app/admin/page.tsx` + `components/admin-portal.tsx` | Admins only (UI gate) |
| `/customers` | `app/customers/page.tsx` | Agents + admins (CRM) |
| `/history` | `app/history/page.tsx` | Agents + admins (admin sees all calls in table) |
| `/api/*` | `app/api/[...slug]/route.ts` → `lib/http.ts` | All API traffic |

**App shell:** `app/layout.tsx` → `components/providers.tsx` (session), `components/nav.tsx` (shared top bar for every authenticated route).

### Components (frontend-only)

| Component | Role |
|-----------|------|
| `providers.tsx` | Session bootstrap `/api/me`, login vs shell |
| `login-screen.tsx` | Login form + GSAP lamps |
| `nav.tsx` | Calls / Customers / History / Admin link / theme / sign out |
| `desk.tsx` | **Entire agent desk** (~700 lines): rack, ticket, CRM docket, call state machine |
| `dialpad.tsx` | Number input + 3×4 pad + call button |
| `sim-lamp.tsx` | Animated SIM row |
| `theme-toggle.tsx` | Light/dark segmented control |
| `admin-portal.tsx` | Stats + charts (admin reports section) |
| `answers.tsx` | SEO/help copy on login |
| `api.ts` | Types + `api()` helper |
| `use-call-audio.ts` | Browser listen WebSocket |
| `use-phone.ts` | Stub |

**State logic (not UI):** `lib/desk-flow.ts` — channels, calls, `selectCallStage`, operations.

### API surface used by the UI

| Method | Path | Used by |
|--------|------|---------|
| POST | `/api/login`, `/api/logout` | Login |
| GET | `/api/me` | Session |
| GET | `/api/events` | Desk (SSE) |
| GET | `/api/channels` | Desk fallback |
| GET/POST | `/api/calls`, PATCH `/api/calls/:id` | Desk, history |
| GET/POST/PATCH | `/api/customers`, lookup, by id | Desk, customers |
| GET/POST/PATCH/DELETE | `/api/admin/agents`, password, assign | Admin |
| GET/PUT | `/api/admin/sims`, gateway, settings | Admin |
| GET | `/api/admin/stats`, `/api/admin/lines` | Admin portal |

### Realtime events (SSE payload)

From `runtime.snapshot()` / `publish()`:

- `channels` — 10 SIM board rows (`state`, `e164`, `callId`, …)
- `ami` — `"up"` \| `"down"`

Desk also polls `/api/calls` every ~2.2s for call list sync.

### Admin vs user separation (today)

| Concern | Behavior |
|---------|----------|
| **Navigation** | Same `Nav` for everyone; `Admin` link if `user.role === "admin"`. |
| **Home `/`** | Agent: full dialer. Admin: message + link to `/admin` (no dialer). |
| **Admin page** | Client check `me.role !== "admin"` → message; still mounted in same shell. |
| **History** | Extra “Agent” column when `me.role === "admin"` (data from API). |
| **Customers** | No role split in UI. |

---

## 2. Screen audit (both roles)

Impact order is for someone **making calls 8+ hours/day**. Screenshot issues called out.

### Agent — `/` (desk)

| Priority | Problem | Impact |
|----------|---------|--------|
| P0 | **SIM board not loaded → “Line in use” / “0 of 0 lines”** | Blocks all outbound calls; looks like busy line (screenshot). Partial mitigations shipped; needs dedicated **connection gate** UI. |
| P0 | **Unclear system health** | “Live updates: Connecting”, “Asterisk: Checking” with no fix path or retry CTA. |
| P1 | **Does not fit 1366×768 without scroll** | Skill requires no page scroll; 3-column grid + tall keypad + CRM docket overflow. |
| P1 | **Call states not scannable** | Stages exist (`ready`, `dialing`, `incoming`, `active`, …) but UI is headline + hint text; no single status banner. |
| P1 | **Keypad not compact** | Skill: max ~360px wide; current pad is full ticket width, large `dial-key` tiles. |
| P2 | **In-call controls incomplete** | Timer yes; hang up + disposition + note yes; **no mute/hold** (stub phone; no API). |
| P2 | **Incoming call** | Answer/Decline present but not “prominent” full-width hero; customer context weak if no CRM match. |
| P2 | **All 10 SIM lines always visible** | Skill: collapse lines with no `e164`; wastes rail space on agent who only cares about own slot + team summary. |
| P2 | **CRM docket competes with dialer** | Third column on desktop; on tablet stacks below — slow during active call. |
| P3 | **Recent calls in docket** | Long durations on stale rows (e.g. 328 min + “No answer”); confusing, erodes trust. |
| P3 | **Keyboard shortcuts** | Hidden in `<details>`; good power-user feature, needs visible hint without clutter. |

### Agent — `/customers`, `/history`

| Priority | Problem | Impact |
|----------|---------|--------|
| P2 | **Same nav as desk** | No “back to call” prominence; agents leave desk context. |
| P2 | **History filters client-side only** | API returns up to 200 rows; no server pagination/search. |
| P3 | **Tables** | Horizontal scroll on small widths; not unified `Table` component. |
| P3 | **Loading/empty** | Present but plain text. |

### Admin — `/admin`

| Priority | Problem | Impact |
|----------|---------|--------|
| P2 | **Same top nav as agents** | Skill: separate admin layout/navigation; today one scroll page with anchor links. |
| P2 | **Very long single page** | Agents, SIMs, gateway, reports — hard to scan; no sidebar IA (Overview, Users, Lines, …). |
| P3 | **Destructive actions** | Remove agent + SIM reassignment use `window.confirm` (good); styling inconsistent with future `Modal`. |
| P3 | **Reports** | `AdminPortal` stats/charts inline; no overview dashboard card grid per skill. |

### Login

| Priority | Problem | Impact |
|----------|---------|--------|
| P3 | **Marketing copy + form** | Functional; theme toggle added; not aligned with future `Card`/`Button` primitives. |
| P3 | **Session wait state** | Plain “Opening the desk…” — minor. |

### Cross-cutting

| Priority | Problem |
|----------|---------|
| P1 | No shared **Button, Input, Card, Badge, Modal, Toast, Sidebar** — everything is global class strings. |
| P1 | Tokens lack **4px spacing scale** and documented type ramp (14px body enforced in skill, not in CSS). |
| P2 | **390px** responsive rules exist in CSS but desk not validated against skill checklist. |
| P2 | **WCAG AA** not audited systematically. |

---

## 3. Admin permissions: backend vs UI

**Enforced on the server (do not rely on UI alone):**

| Action | Enforcement |
|--------|-------------|
| All `/api/admin/*` | `requireAdmin(user)` → 403 |
| Place call | `placeCall`: `user.role !== "agent"` → 403 |
| Agent SIP creds | `/api/me/sip`: agents only |
| Patch call | Non-admin cannot patch another agent’s call (unless `agentId` null) |
| List calls | Non-admin: filtered to own calls in `runtime.listCalls` |
| Call audio WS | `canHear`: admin or owning agent |
| Simulate inbound | Admin only; disabled in production |

**UI-only (cosmetic / convenience):**

| Item | Notes |
|------|-------|
| Hide `Admin` nav link | Non-admins don’t see link; direct URL `/admin` still loads page then shows “Admin access required” — **API calls would still 403**. |
| Admin home on `/` | Short panel instead of dialer — **not** a security boundary. |
| History “Agent” column | Tied to role for display; data scope is API-driven. |

**Conclusion:** Sensitive operations are **backend-enforced**. UI gates improve UX; report-only for this redesign (no auth changes).

---

## 4. Phased implementation plan

Each phase: branch `cursor/frontend-redesign-phase-N-6141`, commit at start, run lint/test/build, screenshots at **390 / 1366 / 1920** (customer numbers redacted), stop for review.

### Phase 0 — Process & docs (no visual change)

**Goal:** Align repo with redesign workflow.

**Files:**

- `AGENTS.md` — add frontend rules block (user-provided).
- `.agents/skills/frontend-redesign/SKILL.md` — add skill file.
- `REDESIGN.md` — this plan (update status after approval).

**Exit:** Build passes; team agrees phase order.

---

### Phase 1 — Tokens & shared primitives

**Goal:** Design system foundation without changing layout.

**Deliverables:**

- `app/tokens.css` (or structured section in `globals.css`): colors, **4px spacing scale** (`--space-1` …), type scale (12/14/16/20/24), radius, shadows, motion durations (align with `DESIGN.md`).
- `components/ui/button.tsx`, `input.tsx`, `card.tsx`, `badge.tsx`, `stack.tsx` — thin wrappers applying tokens (map existing `.primary`, `.danger`, `.btn-lg`, etc.).
- `components/ui/table.tsx` — optional shell for history/customers/admin tables.
- Document token usage in `DESIGN.md` cross-reference (minimal edit).

**Files touched:** `app/globals.css`, `app/layout.tsx` (import tokens), `components/ui/*`, maybe `components/theme-toggle.tsx` (use `Button` variants).

**No API / `desk.tsx` layout changes yet.**

---

### Phase 2 — App shell & connection health

**Goal:** Clear shell, fix misleading connectivity copy (build on recent channel-fetch fixes).

**Deliverables:**

- `components/app-shell.tsx` — slot for nav + main; optional **connection banner** when SSE down or `channels.length === 0` after timeout.
- Refactor `providers.tsx` / `nav.tsx` to use primitives; agent routes show **“Back to calls”** on CRM/history.
- **Disable Call** only when: board not ready, own line busy, AMI down, or `stream === reconnecting"` — with explicit message (not “Line in use” while loading).
- Mock dev fixture: `lib/fixtures/mock-board.ts` + env flag for UI screenshots without live Asterisk.

**Files touched:** `components/providers.tsx`, `components/nav.tsx`, `components/desk.tsx` (banner + labels only), `app/layout.tsx`, new shell/banner components.

---

### Phase 3 — Agent dialer (approve this before Phases 4–6)

**Goal:** Skill-compliant agent screen; **no telephony changes**.

**Deliverables:**

- **Layout:** Target 1366×768 and 1920×1080 **without page scroll** — compact keypad **max 360px**, own-line summary + collapsible “all lines” rack.
- **State strip:** Idle | Dialing | Ringing | Connected | Ending | Failed/Reconciling — one `CallStatusBanner` driven by `selectCallStage`.
- **In-call:** Timer prominent; hang up + disposition + notes; **mute/hold:** either hidden until backend exists or disabled buttons with tooltip “Not available on this desk yet” (no new API).
- **Incoming:** Full-width answer/reject + customer block.
- Split `desk.tsx` into: `agent-desk.tsx`, `line-rack.tsx`, `call-ticket.tsx`, `customer-docket.tsx` (composition only).
- Keyboard: Enter/Esc/shortcuts unchanged behavior.

**Files touched:** `components/desk.tsx` (split), `components/dialpad.tsx`, `components/sim-lamp.tsx`, `app/globals.css` (agent layout grid), `lib/desk-flow.ts` (types only if needed for UI; no logic change).

**Exit:** Tony approves screenshots; checklist from skill signed off for agent screen.

---

### Phase 4 — Admin layout & screens

**Goal:** Separate admin chrome from agent desk.

**Deliverables:**

- `app/admin/layout.tsx` — **admin sidebar**: Overview (reports), Agents, SIM lines, Gateway/settings, link to History.
- Split `app/admin/page.tsx` into sections or sub-routes **only if** no new API needed (can stay one page with `Card` sections + sidebar scroll spy).
- Reuse `Table`, `Button`, confirm pattern for destructive actions.
- Admin visiting `/` → optional redirect to `/admin` (UX only; **confirm with Tony**).

**Files touched:** `app/admin/*`, `components/admin-portal.tsx`, new `components/admin/*`, `app/globals.css` (admin layout).

---

### Phase 5 — Login & marketing surfaces

**Goal:** Login matches tokens; reduced motion respected.

**Deliverables:**

- `login-screen.tsx` uses `Card`, `Button`, `Input`.
- GSAP lamps unchanged or simplified per `DESIGN.md`.
- `ProductAnswers` typography/spacing from tokens.

**Files touched:** `components/login-screen.tsx`, `components/answers.tsx`, `app/globals.css` (login block).

---

### Phase 6 — Customers, history, polish

**Goal:** CRM + history match system; mobile 390px pass.

**Deliverables:**

- Customers/history: `Card` headers, `Table`, empty/loading/error states, filters layout.
- **Pagination:** client-only “load more” or virtualized table if still ≤200 rows (**no new API** unless Tony approves contract extension — default: client slice + “showing N of M”).
- Toast for save success (lightweight component, no new dependency).
- Final contrast pass; `prefers-reduced-motion` audit.
- Remove dead CSS after class migration.

**Files touched:** `app/customers/page.tsx`, `app/history/page.tsx`, `components/ui/toast.tsx`, `app/globals.css`.

---

### Phase 7 — Verification & handoff

- Screenshot matrix all roles × 3 widths.
- Console clean on login, desk (mock), admin, customers, history.
- Update `REDESIGN.md` status + changelog.
- Optional: Storybook **only if** Tony approves new devDependency (default: skip).

---

## 5. Out of scope (unless product changes)

- Mute/hold wired to Asterisk (needs API/AMI design).
- Server-side history pagination/search (API change).
- Replacing SSE with WebSocket.
- sip.js browser registration dialer (`use-phone` real implementation).
- shadcn/Tailwind install (skill says ask first; plan uses CSS tokens + thin React wrappers).

---

## 6. Questions for Tony (before Phase 1)

1. **Agent layout approval gate:** Confirm Phase 3 mockups (wireframe or screenshot) before Phases 4–6 — is that the workflow you want?
2. **Mute / hold:** Show disabled controls with explanation, or omit until backend supports agent-initiated hold?
3. **Admin home:** Should admins land on `/admin` after login instead of `/`?
4. **SIM rack:** Show only agent’s line + “N busy” summary, or full 10-line rack expanded by default?
5. **Dependencies:** Approve **zero** new npm packages for Phases 1–6, or allow a small toast library?
6. **AGENTS.md + skill path:** Commit the blocks you pasted into repo root and `.agents/skills/frontend-redesign/` in Phase 0?

---

**Next step:** Reply with approvals/answers to §6. I will **not** implement Phases 1–7 until you confirm.
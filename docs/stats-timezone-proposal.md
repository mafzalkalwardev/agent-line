# Proposal: align `/api/admin/stats` “today” with shop timezone

## Cause of “Calls today = 1” vs several “Today” rows

- **Recent calls** and friendly dates use **`America/New_York`** (`lib/shop-timezone.ts`, `format-call-time.ts`).
- **`runtime.callStats()`** passes `Intl.DateTimeFormat().resolvedOptions().timeZone` into `summarizeCalls()` — on the VPS this is **UTC**.
- Example (Dec 2 evening ET): calls with `startedAt` `2026-12-02T23:xx:00Z` are **the same shop day** as the agent sees, but **not** “today” in UTC once the UTC date is `2026-12-03` (only calls after midnight UTC count).

Overview **Calls today** now counts from `GET /api/calls` using `isShopToday()` (frontend-only fix). **Talk today** still comes from the stats API (UTC day bucket).

## Proposed backend change (needs approval)

In `lib/runtime.ts` `callStats()`:

```typescript
const tz = process.env.AGENT_LINE_TIMEZONE ?? "America/New_York";
return summarizeCalls(..., now, tz);
```

Optional: document `AGENT_LINE_TIMEZONE` in RUNBOOK. No schema or telephony impact.
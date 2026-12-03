# Call duration display

## Long calls

`formatTalk()` in `lib/stats.ts` shows **hours** when talk time is 60 minutes or more (for example `5 h 28 min 46 sec`). Values under one hour stay `N min M sec`.

## Answered with 0 sec

The portal does **not** rewrite stored timestamps. Duration is `round((endedAt − startedAt) / 1s)` from the database.

Common causes of **Answered** and **0 sec**:

1. **Same-second close** — `endedAt` is in the same whole second as `startedAt` (immediate Hang up or disposition saved on close).
2. **Sub-second span** — start and end differ by less than 500 ms; rounding shows 0 sec.
3. **Bad ordering** — `endedAt` before `startedAt` (rare); duration is forced to 0 for display.

Call history shows a short note and, when one exists, an example call id with the reason from `lib/call-duration.ts`.
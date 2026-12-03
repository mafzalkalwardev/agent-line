# Call result display mapping (approval reference)

Raw data comes from `calls.endedAt` and `calls.disposition`. API dispositions are only: `answered`, `no_answer`, `callback`, `order_confirmed` (or empty).

| endedAt | disposition (raw) | UI kind | UI label |
|---------|-------------------|---------|----------|
| `null` | any | `in_progress` | In progress |
| set | `answered` | `answered` | Answered |
| set | `no_answer` | `no_answer` | No answer |
| set | `callback` | `callback` | Call back |
| set | `order_confirmed` | `order_confirmed` | Order confirmed |
| set | `null`, `""` | `ended` | Ended |
| set | any other string | `ended` | Ended |

**Not used:** `Failed` is not assigned to empty or unknown disposition (hang-up without saving a result → **Ended**).

Implementation: `lib/call-result.ts`.
# Design

## Visual concept

Agent Line looks like the console on an office PBX. The page is a cool gray field. Cards are white. Ten SIM rows sit in a left rail, each with a small status dot, the slot, and the real number. The open call is the center card. The customer record is the right card. Status is a mark on the row, not a filled poster.

## Type

- IBM Plex Sans for the wordmark, headings, numbers, and body. Weight 600 carries headings. Weight 400 carries the shift.
- It comes from Google Fonts through `next/font`. Fallback stack: `"IBM Plex Sans", "Segoe UI", sans-serif`.

## Color

Tokens live in CSS variables. The desk supports **light** (default in CSS) and **dark** (`data-theme="dark"`, default saved preference). Agents switch with **Light / Dark** in the top bar; choice persists in `localStorage`.

**Light (default tokens)**

- Navy `#1B2A4A` (`--ink`, `--accent`). Text and primary buttons.

**Dark (`data-theme="dark"`)**

- Light slate `#E6ECF5` (`--ink`). Primary text.
- Muted `#9AA8BC` (`--muted`). Secondary labels and table headers.
- Amber `#E0A82E` (`--lamp`). Only the ringing mark. It is not a fill for buttons or cards.
- App background `#10151D` (`--paper`). Cards `#1A2331` (`--card`). Hairline borders `#2C3A4F` (`--line`).
- Desk blue `#5A7EC2` (`--accent`). Primary buttons, busy SIM edge, live ticket accent.

An idle row uses the card surface with a gray dot. A busy row takes an accent left edge. A ringing row takes an amber left edge.

## Layout

The exchange rack is a left ledger rail, about 240 pixels wide at 1440 and 1024, holding all ten SIM lamps. The call ticket sits in the wide center. The customer docket is a right sheet, about 320 pixels wide.

Collapse order: at 768 the docket moves under the ticket and the rack becomes one horizontal strip of ten lamps. At 320 that strip wraps to two rows of five, and mute, hang up, and disposition stack full width. The rack is the first region to leave the side column, because the open ticket is the work.

## Motion

- Buttons, links, lamps, and cards use CSS transitions (about 140–200ms, ease-out). Hover brightens primary actions and lifts tactile dial keys. Active state scales to 0.98. `prefers-reduced-motion`: transitions collapse to instant.
- SIM row, Framer Motion on the left edge, about 250ms. Reason: the agent has to see which SIM just seized without reading a status word. `prefers-reduced-motion`: the edge changes instantly.
- Ringing ticket, a fixed amber left edge. Reason: a ringing call must read differently from a connected call across a desk. There is no opacity pulse.
- Customer docket enter, Framer Motion slide from the right, about 240ms. Reason: the record arrives after the call is identified, and the motion matches that arrival. `prefers-reduced-motion`: the docket appears in place.
- Login, one GSAP timeline on ten small dots. Reason: the first screen shows ten lines before an agent signs in. It is not scroll-linked because this page does not scroll. `prefers-reduced-motion`: the dots render in their final state.

## Responsive

Widths to build and check: 320, 768, 1024, 1440.

- No horizontal scroll at those widths.
- Touch targets at least 44px.
- Text wraps. The rack and docket scale inside the viewport.
- Verify 320 and 1440 in the browser, and check 768 and 1024 the same way.

## Logo

The mark uses navy and amber: a short row of line dots, with the wordmark in IBM Plex Sans. Created in the media phase. It is not a sparkle, a robot, or a gradient orb.

# Design

## Visual concept

Agent Line looks like a night-shift telephone exchange for an order desk. Ten line lamps stand in a vertical rack, one lamp for each physical SIM, and the open call is a paper docket slid under a marigold lamp. The center of the screen is the call ticket, the right edge is the customer order slip, and the left edge is the rack. A stranger can tell this is a switchboard without reading the title: numbered lines, one lit call, and a customer slip clipped beside it.

## Type

- Display: Fraunces. It has the weight of a rubber stamp on a delivery docket, so it carries the wordmark, the call state, and the SIM numbers.
- Body: IBM Plex Sans. Agents read this board for a full shift, and Plex stays clear at small sizes in notes, names, and controls.
- Both faces come from Google Fonts through `next/font`. Fallback stack: `"IBM Plex Sans", "Segoe UI", sans-serif` for body and `"Fraunces", "Palatino Linotype", serif` for display.

## Color

Tokens live in CSS variables.

- Dominant indigo `#1B2A4A` (`--ink`). The rack frame, headings, filled busy lamps, and primary buttons. Indigo dye is the night-desk color.
- Accent marigold `#E3A008` (`--lamp`). The ringing lamp, the primary-SIM mark, and the answer control. It is the only color that means "this line needs a person."
- Neutral paper `#F3EEE4` (`--paper`). The page and the docket surface. Text on paper is indigo. Text on indigo is paper.

Idle lamps are paper with an indigo outline. A busy lamp fills with indigo. A ringing lamp takes the marigold stroke. No third brand color.

## Layout

The exchange rack is a left ledger rail, about 240 pixels wide at 1440 and 1024, holding all ten SIM lamps. The call ticket sits in the wide center. The customer docket is a right sheet, about 320 pixels wide.

Collapse order: at 768 the docket moves under the ticket and the rack becomes one horizontal strip of ten lamps. At 320 that strip wraps to two rows of five, and mute, hang up, and disposition stack full width. The rack is the first region to leave the side column, because the open ticket is the work.

## Motion

- Rack lamp, Framer Motion color layout, about 400ms. Reason: the agent has to see which SIM just seized without reading a status word. `prefers-reduced-motion`: the fill changes instantly.
- Ringing ticket, a 1.2s opacity pulse between 1 and 0.72. Reason: a ringing call must read differently from a connected call across a desk. `prefers-reduced-motion`: the pulse is off and the word "Ringing" stays.
- Customer docket enter, Framer Motion slide from the right, about 240ms. Reason: the record arrives after the call is identified, and the motion matches that arrival. `prefers-reduced-motion`: the docket appears in place.
- Login rack, one GSAP timeline, lamps lighting from slot 1 to slot 10. Reason: the first screen teaches the ten-line metaphor before an agent signs in. It is not scroll-linked because this page does not scroll. `prefers-reduced-motion`: all ten lamps render in their final state.

## Responsive

Widths to build and check: 320, 768, 1024, 1440.

- No horizontal scroll at those widths.
- Touch targets at least 44px.
- Text wraps. The rack and docket scale inside the viewport.
- Verify 320 and 1440 in the browser, and check 768 and 1024 the same way.

## Logo

The mark uses indigo and marigold: a vertical lamp in a small rack, with the wordmark in Fraunces. Created in the media phase. It is not a sparkle, a robot, or a gradient orb.

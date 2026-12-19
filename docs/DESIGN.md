# Design

The launch film (`SceneSeen_Cinematic_Launch_1080p.mp4`) and the redesign brief are the source of truth. This replaces the earlier indigo direction (kept in git and in `docs/screenshots/before`).

**Colours** come from the film's source code, reconciled with the brief's approximations; see `packages/design-tokens`. Differences: gold `#F2B544` (film) instead of `#F4B64C`, text `#F3EFE8` instead of `#F3F0EA`; canvas, surface, raised and Similar follow the brief.

**Logo.** No SVG or PNG original exists: the film draws the mark in code. `BrandMark` carries over that exact geometry (two rounded panes, 34 : 8 : 58, corner 14/118). It is never redrawn, recoloured, rotated or put on an image without the dark canvas behind it. Wordmark: Inter 700, uppercase, tracking .28em. Tagline: **See it. Scan it. Shop it.**

**Type.** Inter (OFL) as in the film: tight, heavy sentences (-.03em) and spaced uppercase gold kickers (.28em). IBM Plex Sans Arabic for Arabic, with no letter-spacing and no uppercase tricks.

**The signature: two panes.** The mark is a narrow gold pane (what you found) beside a wide pane (the frame you saw). It is the only ornament:
1. launch and loading: the panes slide together;
2. scanner: the panes close like a shutter at capture, and open onto the results sheet;
3. desktop scenes: the page splits 34 : 58, products beside the picture;
4. the Exact card: the gold outline is the gold pane grown to hold a product.

**Rules.** Gold = primary action or Exact. Teal = Similar. One gold button per view. Film frames carry the colour; surfaces stay quiet. Hairline borders, no glows, gradients only as image scrims, no glass, no sparkles. Every picture has a real caption or timecode. Numbers are tabular. Text on images always sits on a scrim.

**Exact / Similar / unknown.** Exact: gold outlined card, solid gold pill with a check and "Exact match", under it who confirmed it (the actual source). Similar: teal text pill, "Similar", in its own row titled "Similar alternatives", with the line "Not the same item". Brand confirmed: neutral card. Unknown: plain sentence and the next thing to do. No similarity numbers for viewers.

**Motion** (ms): capture 130, sheet 300 spring, tab 190, hover 180, save 150, stagger 42 capped at 200, logo 420 once per launch. The gold sweep runs only while the server is really working. Charts draw once on first data. Reduced motion: fades or nothing. No scroll hijacking, no looping decoration.

**Accessibility.** 4.5:1 text, 3:1 controls, gold focus ring with a dark gap, 44pt / 48dp targets, meaning never by colour alone, RTL mirrored except pictures, timecodes and the logo.

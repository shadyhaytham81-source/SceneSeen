# Visual quality report

Redesign of the website, mobile app, Studio, brand dashboard and admin after the launch film and the Visual Redesign Master Prompt. Branch `feature/integrated-platform`, from tag `pre-redesign` to this commit (`git log pre-redesign..HEAD`). 1–2 Dec 2026, on a MacBook (Apple M4). Local only: nothing was pushed, merged, deployed or published.

## Evidence

| What | Where |
|---|---|
| Before / after screenshots | `docs/screenshots/before`, `docs/screenshots/after` (about 100: 1440, 820, 390, 360; EN and AR) |
| Side by side, before/after and film/product | `docs/screenshots/compare` |
| Interaction recordings | `docs/recordings/*.mp4` (kept on this computer: the repository does not store video; regenerate with `visual_qa.mjs record`) |
| Independent critiques, unedited | `docs/design/critique-1.md`, `docs/design/critique-2.md` |
| Design rules | `docs/DESIGN.md` |
| iPhone instructions | `docs/IPHONE_PREVIEW.md` |

No similarity score is claimed: no measurement was defined. The comparison is by eye, and the pictures are there to check it.

## What was built

- **One motion idea.** The logo's two panes are the launch, the viewfinder, the shutter, the search sweep, the detection box and the gold Exact card. Geometry is shared and tested (`packages/design-tokens/panes.ts`).
- **One continuous scan.** Photo → two-pane shutter → sweep *only while the server is really working* → photo dissolves into the matched frame → box lands on the object → sheet rises with the product. Cancel really aborts the request.
- **Film identity.** Exact logo geometry, gold/teal/off-white on near-black, Inter + IBM Plex Sans Arabic. No onboarding: the first screen shows a real frame, a real box, and Scan.
- **A fictional HD demo**, "The Cairo Hour", from the film's own footage (Pexels licence), analysed by the real pipeline. Marked Demo everywhere.

## Review rounds

1. My review of the builders' work (pass 1).
2. Independent critique 1: "not yet" for website, mobile, Studio and brand; admin "ship for internal use".
3. Pass 2: worked through its 20 points. Critique 2 then counted 10 fixed, 1 mostly, 8 partly, 1 not.
4. Independent critique 2, by a fresh reviewer: **mobile ship**, **admin ship for internal use**, website / Studio / brand ship after named fixes.
5. Pass 3: those fixes. **Pass 3 itself was checked by me, not by a third independent reviewer.**

### Faults found and fixed on the way (more important than looks)

| Fault | Fix |
|---|---|
| Boxes drawn on the wrong video frame in the Studio | Drawn only when paused on the observed shot; tests |
| Boxes beside the object on cropped or 2.39:1 pictures, web and app | Box and picture share one shape (`coverBox`); tests; checked on both shows |
| "T-Shirt" classified as a shirt, so tees never matched tees | Fixed in the taxonomy; tests. **Catalogues imported earlier must be imported again** |
| Children's tees offered as Similar to an adult's | Excluded by title; test |
| Hoodie offered as Similar to a tee | Other kinds only when the same kind has nothing |
| One tiny object crop made publishing an episode fail | Own crops have no minimum size; test |
| Report drew a day in the future; 0.00 % and one-bar "trends" | Real last day; "Too few days for a trend"; "No clicks yet" |
| Scraped development catalogue visible to the public in the demo | Not loaded unless `DEMO_LOCAL_CATALOGUE=1` |
| Demo numbers could pass for real ones | "Demo" on Exact cards, footer, report, app |
| Preview left servers reachable on the Wi-Fi after its terminal closed | Stops everything; tested |

### Critique points not followed, and why

- *Run the sweep once, outline the object while searching:* the object is not known yet; showing a box would be invented.
- *"Black car" is a wrong label:* it is the model's unreviewed suggestion, marked Suggested, in the screen whose job is to correct it. It is not public.
- *Arabic product and episode names:* brand data has no Arabic name field. Interface, show titles, object names and colours are Arabic. A data-model change, not made here.
- *Necklace letterboxed in Discover:* the photo is under 160 px tall; enlarging it would be blurry.

## Tests (final run)

| Check | Result |
|---|---|
| Python, all (platform 250, scene pipeline and matching the rest) | 433 passed |
| Python slow (real models) | 11 passed |
| Shared client and motion | 14 passed |
| Website and work areas | 54 passed, types clean |
| Mobile | 64 passed, types clean, expo-doctor 20/20 |
| Whole product in a browser, production build: brand applies → import → video analysed → identified → verified → published → QR → photo recognised / unknown photo refused → shop link → report → revoke | 12 of 12 |
| Mobile export web, iOS, Android | succeeds |
| `preview.py --phone`: API, site, Metro, iOS manifest and bundle on the LAN, QR in the terminal, clean stop | works (about 7 s when already built) |

## Accessibility

axe (WCAG 2.0/2.1 A and AA) on the main public pages EN and AR, the main work pages and the app's web build: **0 findings at the end**. Found and fixed: keyboard-unreachable tables, pictures without alternative text in the app, radio/switch state, a prohibited label. Arabic is mirrored, the film picture and logo are not. Reduced motion is implemented and unit-tested; targets are at least 44 pt by construction.
**Not done:** VoiceOver and TalkBack by a person, a keyboard-only walk of every page, colour-blind users. axe finds only part of all problems.

## Performance (website, production build, simulated phone: 4× slower CPU, 150 ms latency, limited bandwidth)

| Page | Largest paint | Layout shift | Blocking | Scroll |
|---|---|---|---|---|
| Home | 1.11 s | 0 | 118 ms | 61 fps |
| Episode | 1.28 s | 0 | 42 ms | 61 fps |
| Scene | 1.28 s | 0 | 28 ms | 61 fps |
| Product | 1.40 s | 0 | 22 ms | 61 fps |
| Scan | 0.74 s | 0 | 7 ms | 61 fps |

A simulation on a fast Mac with a local server, not a phone on Egyptian mobile data.

## Devices and browsers

| | Status |
|---|---|
| Chromium at 1440, 820, 390×844, 360×640 (EN, AR) | every page checked automatically (no console errors, no sideways scroll); the main screens of each size looked at, not every one of the ~100 pictures |
| Mobile app in Chromium (web build, fake camera) | looked at |
| **Real iPhone or Android phone** | **not tested.** No phone was attached, and this Mac has no Xcode or Android SDK. Camera, haptics, gesture feel, native frame rate, Arabic restart, large text: unknown until someone follows `docs/IPHONE_PREVIEW.md` |
| Safari, Firefox | not tested |

Expo Go cannot show the final icon, splash or `sceneseen://` links; those need a development build (Apple account, not bought).

## Still open

1. A pass on a real phone.
2. Shared product picture transition in the native app (the picture fades instead; it is not stable in the library on web).
3. Arabic product and episode names in the data.
4. Product photos: the demo's are crops of the film. Real brands' photos will look better and will need checking.
5. Studio's object search covers the loaded objects only (100).
6. Recognition on real phone photos, human ground-truth labels and the legal review are unchanged by this work: still missing (`docs/EVALUATION_PLATFORM.md`, `docs/SECURITY.md`).
7. `data/platform-before-*` are old demo databases moved aside while reloading; safe to delete (not in Git).

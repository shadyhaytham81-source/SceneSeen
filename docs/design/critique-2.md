# Independent design critique, round 2 (1 Dec 2026)

By a fresh reviewing agent that did not build the product. Unedited. Our answer is in VISUAL_QUALITY_REPORT.md.

SceneSeen round-2 review. I opened every app-*, web-*, phone-*, phone-ar-home/scene/product/scan, small-*, studio-*, brand-* and admin-* image I was asked for, plus all 8 frame sheets. I did not open the phone-* and phone-ar-* pages other than those named, and I did not open the app-show/settings/small-scene/small-scan images or the remaining web and admin pages.

**1. Round-1 issues 1-20**
1. Mobile scene fold: fixed. The Exact card with price and Shop now is on the first screen in the app, and a pinned product bar sits above the nav on the phone web build.
2. Nav collision: fixed. Only the Next.js "N" badge still overlaps "Home".
3. Duplicate result block: fixed. The result is one Exact card plus one Similar row.
4. Discover filters: fixed. One search field, a Filter button, 6 pills, and the product wall first.
5. Product wall crops: partly. The necklace is still letterboxed in a dark box, and the sofa and necklace are soft.
6. Similar alternatives: partly. The kids' tees are gone, but "Zip hoodie" is in a T-shirt Similar row (backend/demo_cairo.py:29).
7. Scene page: partly. The signature and the thin timeline are good. The Similar row is hard-clipped mid-caption ("Relaxed tee", "Heavyweight…") and there is dead space under the page.
8. Desktop scan: not fixed. See issue 1 below.
9. Photo and QR labels: fixed.
10. "Finding the scene": partly. The still is bigger and a gold line sweeps it, but no object is outlined while it searches.
11. Home hero: partly. The "S2 E4 · 0:00" caption is added. The scrim still cuts the bottom of the shirt and box. The thumbnail row is still cut at the fold.
12. Brands: fixed. Dev-only brands are hidden, there are photo rows, and "6 products" replaces the pills.
13. Studio overview: fixed. Drop zone, one gold button, truncated credit.
14. Studio review: partly. Search, "Needs review (10)" and named scenes are in. "Black car" still shows a jacket crop, and "More filters" sits alone with nothing under it.
15. Publish: fixed. One sentence plus a real Exact card preview.
16. Brand report: fixed. "Too few days" with a per-day table, "No clicks yet", and a "Demo data" line.
17. Brand overview: partly. "11 of 11 ready" and the placements list are in. The sofa hero is still a letterboxed box.
18. Admin overview: fixed. "1 waiting" and a gold Review button come first.
19. Admin verification: mostly fixed. The two panes now differ, and A/R shortcuts are in. The evidence text is still the circular "known by construction".
20. Arabic: partly. The UI and object labels are Arabic. Product names, "Night drive", the brand name and the product description stay English (the description's full stop lands on the wrong side).

**2. Verdict per surface**
- Website: ship after issues 1 and 2.
- Mobile app: ship. It is the best surface.
- Studio: ship after issue 4.
- Brand: ship once the thumbnails are fixed (issue 5).
- Admin: ship for internal use.

**3. Remaining issues, ranked**
1. HIGH. `apps/web/src/app/(site)/scan/page.tsx`. On desktop it is still a camera view. The timecode overprints the wordmark at top-left. A desktop user cannot scan. Fix: above 900px show a QR code, "Open on your phone", and "Upload a screenshot". Keep the camera for touch devices only.
2. HIGH. The Similar logic, `backend/demo_cairo.py:29` and the web scene Similar row. A hoodie appears under a tee. Fix: require the same category as the Exact item, and show fewer items if needed.
3. MED. Web scene and episode pages. The Similar row is cut off at the container bottom, with captions sliced. Fix: let the panel grow or scroll, and show names and prices fully.
4. MED. Studio review. The selected object "Black car" has a jacket thumbnail. A producer would approve the wrong label. Fix: correct the label or the crop in the demo data.
5. MED. Brand Products table. The thumbnails are crops of the backdrop (the white tee shows maroon, the sneakers show brown). Fix: crop to the object's box.
6. MED. Arabic. English product names, "Night drive" and the product description. Fix: add Arabic strings to the data, and set the description `dir` correctly.
7. LOW. The web home hero scrim fades the shirt. Fix: end the scrim above the box bottom, or move it below the frame.
8. LOW. Scan "Finding the scene": outline the detected object in gold before the sheet rises.
9. LOW. Admin verification: reword the evidence to "Demo item: identity set by the demo data".
10. LOW. Brand overview sofa hero: use a full-bleed 16:9 crop.
11. LOW. Discover necklace: use cover fit like the other tiles.
12. LOW. Admin overview's raw technical string (database and OS version) is fine for internal use. Move it behind a "System details" link.

Retraction: in round 1 I called the mobile nav collision a likely product bug. It is only the dev badge.

**4. Truthfulness**
- The "Demo" tags, "may have changed" and "Listed as available by the brand" wording are now honest.
- The Studio "Black car" label over a jacket crop is a wrong label (issue 4).
- Brand Products thumbnails do not show the product (issue 5).
- Brand figures change between captures (impressions 209 to 242, scans 11 to 12) because each capture adds events. The report carries a "Demo data" line but the overview does not, so add it there.
- The Exact evidence is still circular, but it is labelled as a demonstration.

**5. Could not judge**
- Real focus rings and keyboard order.
- Contrast ratios (judged by eye only).
- Motion timing and easing, from 4 fps frames.
- Whether the Studio video controls are custom or native.
- The tablet screens (excluded).
- How the real camera scan behaves, since the green picture is a fake camera.
- The mobile web scene below the first screen.

Next step: do issues 1-3 and the Studio "Black car" label (issue 4), then re-shoot web-scan, web-scene and studio-review.

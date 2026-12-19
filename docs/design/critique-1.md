# Independent design critique, round 1 (1 Dec 2026)

By a separate reviewing agent that did not build the product, from screenshots and 4 fps frame sheets. Unedited; our answer to each point is in VISUAL_QUALITY_REPORT.md.

SceneSeen design critique (stills plus 4 fps frame sheets). Screens are in /private/tmp/claude-501/crit/ and the brand rules are in /Users/shady/Projects/SceneSeen/docs/DESIGN.md. Not individually opened: phone-scan, phone-ar-product, phone-ar-home, small-home, small-product, small-scan, tablet-*, and studio-review-frames and brand-report-frames. Not judgeable from stills: motion easing and timing, real focus rings, keyboard order, contrast values (judged by eye only), RTL behaviour beyond phone-ar-scene.

1. VERDICTS
- Website: not yet. The home hero and the scene page are near Apple TV / Mubi quality, but Discover, Brands and the product page fall back to a filter-form and card-grid template.
- Mobile: not yet. The scan, shutter and sheet sequence is the strongest thing in the product, but the scene page pushes the products below the fold and the bottom nav is collided.
- Studio: not yet. Review is task-shaped, but Overview and Publish read as a settings page.
- Brand: not yet. The sofa hero is editorial, but the report is a competent template with a single-bar chart and undefined 0.00% metrics.
- Admin: ship for internal use. Verification is good; Overview is a bare settings list.

2. RANKED ISSUES

BLOCKERS
1. Mobile, phone-scene.jpg, small-scene.jpg. The first screen ends at the "Heavyweight white tee" title, so price and Shop now are below the fold or behind the nav. The hero sits in a tall black letterbox and a stray tick sits above the film strip. Fix: cap the image at about 40% of viewport height with no dead band and delete the tick. Pin a collapsed product row (thumb, name, price, gold "Shop now") above the nav.
2. Mobile, phone-scene.jpg, phone-product.jpg. The "Home" nav label collides with the dev badge (not product, so recheck with it off). The raised Scan button overlaps content. Fix: 96px bottom padding so the Scan button never covers "Shop now".
3. Mobile and web, app-result-3500.jpg, web-scan-to-product-frames.jpg. After the Exact card and Similar row, a second "Items we spotted in your photo... not confirmed matches" block appears in the frames. Fix: one result block per object; collapse the extra under "Also in this photo".

MAJOR
4. Web, web-discover.jpg. Five empty inputs, a native select and 13 long category pills come before any product. Fix: lead with the product wall. Use one search field plus a "Colour / Price / Sort" popover. Show 6 pills plus "More" with short names ("T-shirts & tops"). Remove the internal copy "(photos show two garments)".
5. Web, web-discover.jpg, web-brand.jpg, home frames. The product wall mixes a sofa, a blurry upscaled necklace and mixed crop ratios. Fix: fixed 4:5 frame with cover fit and a minimum source size of 300px, falling back to the scene frame. Add a corner scene-thumbnail inset to tie each product to its film.
6. Web, web-scene.jpg, web-product.jpg. Similar alternatives for an adult man's tee are kids' tees ("Off White Oversized Kids Tee", "Let Go Oversized Kids Tee"). Fix: filter Similar by audience and gender; show fewer than 3 if needed. Lead the demo with the jacket scene, a stronger image than a plain white tee.
7. Web, web-scene.jpg, web-episode.jpg. The page is two boxes with dead space under the hero and stray ticks above the strip. The 34:58 two-pane signature is not strong enough to read as a signature. Fix: let the picture run the full height of the right column; make the strip a thin timeline with one gold playhead.
8. Web, web-scan.jpg. Desktop shows a camera view with "Point at the screen". The timecode overlay collides with the wordmark. A desktop user has no phone to point. Fix: over 900px, show "Open on your phone" with a QR code plus "Upload a screenshot".
9. Mobile scan, app-scan-frames.jpg. The two side icons (photo, QR) are unlabelled. Fix: 12px labels "Photo" and "QR" under 48dp icons.
10. Mobile, app-result-900.jpg. The "Finding the scene" state is a small still with a gold sweep and lots of black. Nothing shows what is being recognised. Fix: grow the still to about 62% height, run the sweep once, outline the detected object in gold, then raise the sheet. Cancel stays 48dp.
11. Web home, web-home.jpg. The hero label box stops at the bottom-right of the image and the lower gradient fades the shirt into the page. The thumbnail row is cut at the fold with no text. Fix: match the box to the Exact card's 2px outline, add a caption "S2 E4 · 0:00", and show one product card under the hero.
12. Web, web-brands.jpg. A bare text list at 48px bold. "IN YOUR SHOE: Locally scraped catalogue for development only. Not a SceneSeen partner" is shown publicly. Brand pages show six identical "S2 E4" pills. Fix: hide dev-only brands from the public, add a product photo row per brand, and collapse the pills into "S2 E4 · 6 products".
13. Studio, studio-overview.jpg. The Rights table shows the full Pexels ID string in a narrow column, so rows are about 270px tall. The upload field is the browser's "Choose File No file chosen". Two analyse buttons compete, one gold. Fix: truncate the credit to "Pexels licence" with a popover, use a drop zone, and keep one gold button, "Open review".
14. Studio, studio-review.jpg. Native video controls, an unlabelled "Filter objects" with no field, scenes named "1. Untitled ... 6. Untitled". The selected "Black car" shows a leather jacket crop. Fix: custom controls, a visible search field with "Needs review (10)", scenes named by first object. Fix or flag the wrong label.
15. Studio, studio-publish.jpg. Five equal stat blocks including "Unidentified 10". The "Preview of an Exact card" has no price or Shop button. Fix: one sentence ("6 Exact products go live; 10 objects have no match and show Similar or nothing") and a preview of the real viewer card.

MINOR
16. Brand, brand-report.jpg. One bar for the whole month, a tooltip overflowing the chart, and huge "0.00%" / "0" figures. Fix: "Not enough days yet" plus a per-day table under 7 days, and "No clicks yet" in place of 0.00%.
17. Brand, brand-overview.jpg. A blurry sofa hero, an empty page below it, and a decorative "100%" bar. Fix: text "11 of 11 ready" and fill the space with the placements list.
18. Admin, admin-overview.jpg. "Configuration" is a bare link, totals sit in one grey line, activity is one bar. Fix: "1 waiting for verification" first with a gold "Review" button; demote the rest.
19. Admin, admin-verification.jpg. Both panes are the same blurry image, so a reviewer cannot tell them apart. Fix: label the demo, show the full-resolution episode frame beside the catalogue photo, and add A / R shortcuts like the Studio.
20. Arabic, phone-ar-scene.jpg. The mirroring is right, but product names and "Night drive" stay English. Fix: Arabic names in the data; keep timecodes left-to-right per DESIGN.md.

3. DO NOT CHANGE
- Logo geometry, wordmark and the gold / teal / off-white palette; they match the film.
- The home hero type and the single gold "Scan" pill.
- The Exact card (gold outline, check pill, "Confirmed by the stylist") and the separate teal "Similar alternatives" row with "Not the same item."
- The shutter, panes and rising sheet in the scan frames, and the gold hotspot box on the scene frame.
- The concept player ("Shop the scene", side panel, "no video is played" disclosure).
- Studio review shortcuts (C, X), Admin's split verification view, the Placements table, and the Shows page's alternating editorial layout.

4. FIRST-TIME WALKTHROUGH
1. The mobile home hero says "See what is in it", not "Scan". The gold camera is the only cue and it is unlabelled (app-home.jpg). Add a "Scan" label.
2. The unlabelled photo and QR icons on the scan screen add a second question.
3. At "Finding the scene" there is no hint of what is being matched. The result sheet is a good reward.
4. "Found it" plus "Open scene / Open the episode" links come before the product. The user wants the shirt, not the episode.
5. On scene pages the products are below the fold (issue 1), so a user may never see Shop now.
6. Desktop users have no phone-less route into scanning (issue 8).

5. TRUTHFULNESS RISKS
- The Exact label "Confirmed by the stylist" is backed in demo data by evidence reading "the product photo is this object's own frame, so the identity is known by construction". That is circular, so do not ship the label on demo items without a "Demo" tag.
- Exact products are crops of the film presented as catalogue photos, which could be mistaken for the real item photo.
- Kids' tees shown as Similar for an adult shirt (issue 6).
- Scraped "IN YOUR SHOE" items appear publicly as Similar although the site says they are not a partner. Prices (EGP 349) could be read as live offers; add "may be out of date".
- The brand dashboard shows 106 impressions and "Exact 50 / Similar 6" from one demo day with 0 clicks, which looks like real analytics. Label it "Demo data".
- "Available" on the product page with "Shop now" going to https://example.com has no real stock check. Remove it or reword.
- The long Pexels ID credit on the episode page is honest but noisy. Move it behind a "Credits" link.

NEXT STEP: fix issues 1-3 on mobile first (dev badge hidden to recheck the nav), then re-shoot the scene page at 390x844 with the Exact price visible on the first screen.

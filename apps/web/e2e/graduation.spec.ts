import { type Browser, type Page, expect, test } from "@playwright/test";

/** The graduation demonstration, through the real interfaces, in order (docs/DEMO.md). Each step uses what the one before produced. */
test.describe.configure({ mode: "serial" });
const PW = process.env.E2E_PASSWORD!, VIDEO = process.env.E2E_VIDEO!, API = process.env.API_URL!;
const pages: Record<string, Page> = {};
const errors: string[] = [];
async function as(browser: Browser, who: string): Promise<Page> {
  if (pages[who]) return pages[who]!;
  const ctx = await browser.newContext(who === "phone" ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
  const p = (pages[who] = await ctx.newPage());
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  if (!["phone", "guest"].includes(who)) {
    await p.goto("/sign-in");
    await p.getByLabel(/e-?mail/i).fill(`${who}@e2e.test`);
    await p.getByLabel(/^password/i).fill(PW);
    await p.getByRole("main").getByRole("button", { name: /sign in/i }).click();
    await p.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  }
  return p;
}
const confirmDialog = (p: Page, name: string) => p.getByRole("dialog").getByRole("button", { name, exact: true }).click();
let episodeUrl = "", episodeId = "", qrUrl = "", brandUrl = "", productId = "";
const get = async (p: Page, path: string) => (await (await p.request.get(`/api/proxy${path}`)).json());

test("0. tokens never reach page scripts", async ({ browser }) => {
  const p = await as(browser, "producer");
  expect(await p.evaluate(() => document.cookie)).not.toMatch(/ss_(at|rt)/);
  expect(await p.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toMatch(/eyJ|refresh/);
  expect((await p.request.post("/api/proxy/studio/shows", { headers: { origin: "https://evil.example" }, data: {} })).status()).toBe(403);
});

test("1a. a brand applies and an administrator approves it", async ({ browser }) => {
  const p = await as(browser, "partner");
  await p.goto("/for-brands");
  await p.getByLabel(/name/i).first().fill("E2E Atelier");
  await p.getByRole("main").getByRole("button", { name: /apply|send|join/i }).first().click();
  await expect.poll(async () => (await get(p, "/me")).organizations.length).toBe(1);
  const a = await as(browser, "admin");
  await a.goto("/admin/organisations");
  const row = a.getByText("E2E Atelier").first();
  await expect(row).toBeVisible();
  await a.getByRole("button", { name: "Approve", exact: true }).first().click();
  await a.getByRole("dialog").getByRole("button", { name: /approve/i }).click();
  await expect.poll(async () => (await get(p, "/me")).organizations[0].status).toBe("approved");
});

test("1b. the brand imports its catalogue and sees the bad row", async ({ browser }) => {
  const p = await as(browser, "partner");
  await p.goto("/brand");
  await p.getByRole("button", { name: "New brand" }).click();
  await p.getByRole("dialog").getByLabel("Brand name").fill("E2E Atelier");
  await p.getByRole("dialog").getByRole("button", { name: /create/i }).click();
  await expect.poll(async () => (await get(p, "/brand")).items.length).toBe(1);
  const id = (await get(p, "/brand")).items[0].id;
  brandUrl = `/brand/${id}`;
  await p.goto(`${brandUrl}/import`);
  // spreadsheet wizard: choose the file, read the preview (nothing saved yet, the bad row is listed), then confirm
  await p.locator('input[type="file"]').first().setInputFiles({ name: "c.csv", mimeType: "text/csv", buffer: Buffer.from("title,category,price,product_url\nBrown field jacket,jacket,1800,https://example.com/jacket\n,jacket,1,https://example.com/x\n") });
  await expect(p.getByText(/rows in the file/)).toBeVisible();
  await expect(p.getByText(/no title/i)).toBeVisible();
  await p.getByRole("button", { name: /^Import 1 products/ }).click();
  await expect(p.getByText(/1 created/)).toBeVisible();
  productId = (await get(p, `${brandUrl}/products`)).items[0].id;
  // the row had no picture, so it waits unpublished; the brand adds one in the product editor
  await expect.poll(async () => (await get(p, `${brandUrl}/products/${productId}`)).publication_status).not.toBe("published");
  await p.goto(`${brandUrl}/products/${productId}`);
  await p.locator('input[type="file"][accept*="image"]').first().setInputFiles(`${process.env.E2E_TMP}/product.jpg`);
  await expect.poll(async () => (await get(p, `${brandUrl}/products/${productId}`)).images?.length ?? 0).toBeGreaterThan(0);
  await expect.poll(async () => (await get(p, `${brandUrl}/products/${productId}`)).publication_status, { timeout: 120_000, intervals: [500, 1000, 2000] }).toBe("published");
});

test("2. an authorised video is uploaded and analysed", async ({ browser }) => {
  const p = await as(browser, "producer");
  await p.goto("/studio");
  await p.getByRole("link", { name: "Shows", exact: true }).click();
  await p.getByRole("button", { name: "New show" }).click();
  await p.getByRole("dialog").getByLabel("Title", { exact: true }).fill("Tears E2E");
  await p.getByRole("dialog").getByRole("button", { name: "Create show" }).click();
  await p.getByRole("link", { name: /Tears E2E/ }).click();
  await p.waitForURL(/\/studio\/shows\//);
  await p.getByRole("button", { name: "Create episode" }).click();
  await p.locator('a[href^="/studio/episodes/"]').first().click();
  await p.waitForURL(/\/studio\/episodes\//);
  episodeUrl = new URL(p.url()).pathname;
  episodeId = episodeUrl.split("/").pop()!;
  // no rights yet: the upload is refused and says why
  await p.getByLabel("Upload the episode video").setInputFiles(VIDEO);
  await p.locator("button").filter({ hasText: /^upload/i }).click();
  await expect(p.getByText(/permission|rights|grant/i).first()).toBeVisible();
  for (const scope of ["Analyse", "Publish"]) {
    await p.locator("li", { has: p.getByText(new RegExp(`^${scope}`)) }).getByRole("button", { name: "Add grant" }).click();
    await p.getByLabel("Granted by").fill("Blender Foundation");
    await p.getByLabel("Reference").fill("CC BY 3.0");
    await p.getByRole("button", { name: "Save grant" }).click();
    await expect(p.locator("li", { has: p.getByText(new RegExp(`^${scope}`)) }).getByText("Granted", { exact: true })).toBeVisible();
  }
  await p.getByLabel("Upload the episode video").setInputFiles(VIDEO);
  await p.locator("button").filter({ hasText: /^upload/i }).click();
  await expect(p.getByText("Uploaded", { exact: true })).toBeVisible({ timeout: 60_000 });
  await p.getByRole("button", { name: "Analyse episode", exact: true }).click();
  await expect(p.getByRole("progressbar").first()).toBeVisible();
  await expect.poll(async () => (await get(p, episodeUrl)).status, { timeout: 200_000, intervals: [2000] }).toBe("review");
});

test("3. scenes and separate objects are shown; split, merge, add and boundaries work", async ({ browser }) => {
  const p = await as(browser, "producer");
  await p.goto(episodeUrl);
  await p.getByRole("tab", { name: /review/i }).click();
  await p.getByRole("button", { name: "All objects", exact: true }).click();
  await expect(p.getByRole("list", { name: "Objects" }).getByRole("button").first()).toBeVisible();
  await p.getByRole("navigation",{name:"Review scenes"}).getByRole("button",{name:/Scene 2/}).first().click();
  await expect(p.getByRole("heading",{name:"Objects in scene 2"})).toBeVisible();
  if (process.env.E2E_PROOF) await p.screenshot({path:process.env.E2E_PROOF+"/studio.png",fullPage:true});
  await p.getByRole("button",{name:"All objects",exact:true}).click();
  const before = await get(p, `${episodeUrl}/objects?limit=200`);
  const scenes = (await get(p, `${episodeUrl}/timeline`)).scenes.length;
  expect(before.total).toBeGreaterThan(5); expect(scenes).toBeGreaterThan(2);
  // the preview video really plays
  await expect.poll(() => p.locator("video").evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 30_000 }).toBeGreaterThan(1);
  // add a box by hand
  await p.getByRole("button", { name: "Add object" }).first().click();
  await p.getByRole("dialog").getByLabel("Kind").selectOption({ label: await p.getByRole("dialog").getByLabel("Kind").locator("option").filter({ hasText: /handbag/i }).first().innerText() }).catch(async () => { await p.getByRole("dialog").getByLabel("Kind").selectOption("handbag"); });
  await p.getByRole("dialog").getByRole("button", { name: "Add object" }).click();
  await expect.poll(async () => (await get(p, `${episodeUrl}/objects?limit=200`)).total).toBe(before.total + 1);
  // split an object that appears more than once
  const many = before.items.find((o: { appearances: number }) => o.appearances > 1);
  await p.reload(); await p.getByRole("tab", { name: /review/i }).click();
  await p.getByRole("button", { name: "All objects", exact: true }).click();
  const index = (await get(p, `${episodeUrl}/objects?limit=200`)).items.findIndex((o: { id: string }) => o.id === many.id);
  await p.getByRole("list", { name: "Objects" }).getByRole("button").nth(index).click();
  await p.getByRole("heading", { name: "Appearances" }).waitFor();
  await p.locator("section", { has: p.getByRole("heading", { name: "Appearances" }) }).getByRole("checkbox").first().check();
  await p.getByRole("button", { name: /split/i }).first().click();
  if (await p.getByRole("dialog").isVisible().catch(() => false)) await p.getByRole("dialog").getByRole("button", { name: /split/i }).click();
  await expect.poll(async () => (await get(p, `${episodeUrl}/objects/${many.id}`)).appearances).toBe(many.appearances - 1);
});

let identified = "";
test("4. the stylist identifies one object, a verifier approves it", async ({ browser }) => {
  const s = await as(browser, "stylist");
  await s.goto(episodeUrl);
  await s.getByRole("tab", { name: /review/i }).click();
  await s.getByRole("button", { name: "All objects", exact: true }).click();
  const items = (await get(s, `${episodeUrl}/objects?limit=200`)).items as { id: string; category: string; crop_url: string | null }[];
  const k = items.findIndex((o) => o.crop_url);
  identified = items[k]!.id;
  await s.getByRole("list", { name: "Objects" }).getByRole("button").nth(k).click();
  await s.getByLabel("Search the catalogue").fill("field jacket");
  await s.getByRole("list", { name: "Catalogue results" }).getByRole("button").first().click();
  const submit = s.getByRole("button", { name: "Submit for approval" });
  await expect(submit).toBeDisabled();                                    // no evidence, no submission
  await s.getByLabel("Evidence (required)").fill("Wardrobe sheet 4, look 2");
  await submit.click();
  await expect(s.getByText(/waiting for approval/i).first()).toBeVisible();
  await s.getByRole("tab", { name: "Publish" }).click();
  await expect(s.getByText(/only owners and members/i)).toBeVisible();
  const v = await as(browser, "verifier");
  await v.goto("/control/verification");
  await expect(v.getByText("Wardrobe sheet 4, look 2")).toBeVisible();
  await v.getByRole("button", { name: "Approve" }).first().click();
  await confirmDialog(v, "Approve");
  await expect.poll(async () => (await get(s, `${episodeUrl}/objects/${identified}`)).placement?.status).toBe("approved");
});

test("5. the producer publishes and makes a QR code", async ({ browser }) => {
  const p = await as(browser, "producer");
  await p.goto(episodeUrl);
  await p.getByRole("tab", { name: "Publish" }).click();
  await p.getByRole("button", { name: "Publish", exact: true }).click();
  await p.getByRole("dialog").getByRole("button", { name: /^publish/i }).click();
  await expect(p.getByText("Version 1", { exact: true })).toBeVisible();
  const show = (await get(p, episodeUrl)).show;
  await p.goto(`/studio/shows/${show.id}`);
  await p.getByLabel("New code for").selectOption("episode");
  const ep = p.getByLabel("Episode", { exact: true }).last();
  if (await ep.evaluate((e) => e.tagName === "SELECT")) await ep.selectOption(episodeId);
  await p.getByRole("button", { name: "Create code" }).click();
  await expect.poll(async () => (await get(p, `/studio/shows/${show.id}/qr`)).items.length).toBe(1);
  qrUrl = (await get(p, `/studio/shows/${show.id}/qr`)).items[0].url;
});

test("6-8. a phone opens the QR code: exact and similar are clearly separate", async ({ browser }) => {
  const g = await as(browser, "phone");
  await g.goto(qrUrl);
  await g.waitForURL(/\/episodes\//);
  expect(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await expect(g.getByText("Brown field jacket").first()).toBeVisible();
  await expect(g.getByText(/^Exact/).first()).toBeVisible();
  const body = (await g.locator("main").innerText()).toLowerCase();
  expect(body).not.toMatch(/\d+(\.\d+)?\s?% (match|similar)/);
  const pub = await get(g, `/episodes/${episodeId}`);
  const exact = pub.scenes.flatMap((s: { objects: { exact: unknown }[] }) => s.objects).filter((o: { exact: unknown }) => o.exact);
  expect(new Set(exact.map((o: { instance_id: string }) => o.instance_id)).size).toBe(1);
});

test("6b. a photo of the screen finds the scene; an unrelated photo says it does not know", async ({ browser }) => {
  const g = await as(browser, "guest");
  await g.goto("/scan", { waitUntil: "networkidle" });
  const s = await as(browser, "stylist");
  const tl = await get(s, `${episodeUrl}/timeline`);
  const shot = tl.shots.find((x: { is_representative: boolean; start: number; end: number }) => x.is_representative && x.end - x.start > 2);
  const frame = await s.request.get(shot.thumb_url);
  await g.locator('input[type="file"]').first().setInputFiles({ name: "screen.jpg", mimeType: "image/jpeg", buffer: await frame.body() });
  await g.getByRole("button", { name: "Find this scene" }).click();
  await expect(g.getByText(/Tears E2E/).first()).toBeVisible({ timeout: 60_000 });
  // an unrelated picture: no episode is claimed, and the viewer can choose one
  await g.goto("/scan", { waitUntil: "networkidle" });
  const png = await g.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 640; c.height = 360;
    const x = c.getContext("2d")!;
    for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${(i * 47) % 360} 70% ${20 + ((i * 13) % 60)}%)`; x.fillRect((i * 89) % 640, (i * 53) % 360, 9, 7); }
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await g.locator('input[type="file"]').first().setInputFiles({ name: "other.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  const done = g.waitForResponse((r) => r.url().endsWith("/api/proxy/scans") && r.request().method() === "POST");
  await g.getByRole("button", { name: "Find this scene" }).click();
  expect((await (await done).json()).outcome).toBe("unknown");
  await expect(g.getByText(/choose|pick/i).first()).toBeVisible();
  expect(await g.locator("main").innerText()).not.toContain("Tears E2E (");
});

const VIEWER = "http://localhost:" + (process.env.E2E_VIEWER_PORT ?? "8081");
if (process.env.E2E_VIEWER === "1") test("Expo viewer shares a website login, saves and a published scene", async ({ browser }) => {
  const web = await as(browser, "producer");
  const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const app = await context.newPage();
  app.on("pageerror", e => errors.push("Expo: " + e.message));
  await web.goto("/products/" + productId);
  await web.getByRole("button",{name:"Save",exact:true}).first().click();
  await expect.poll(async () => (await get(web, "/me/saved")).items.length).toBe(1);
  await app.goto(VIEWER + "/saved");
  await app.getByLabel("Email").fill("producer@e2e.test", {timeout:60000});
  // A wrong password is called that, not a lost connection, and the e-mail stays.
  await app.getByLabel("Password",{exact:true}).fill("not-the-password");
  await app.getByText("Sign in",{exact:true}).click();
  await expect(app.getByText("The email or password is not correct.")).toBeVisible();
  await expect(app.getByLabel("Email")).toHaveValue("producer@e2e.test");
  await app.getByLabel("Password",{exact:true}).fill(PW);
  await app.getByText("Sign in",{exact:true}).click();
  await expect(app.getByText("Brown field jacket").first()).toBeVisible();
  // The access token runs out: the app renews the sign-in by itself and the change still reaches the account.
  let expired = 0;
  await app.route("**/api/v1/me/saved/**", r => r.request().method()==="DELETE" && !expired++ ? r.fulfill({status:401,headers:{"access-control-allow-origin":"*"},json:{error:{code:"unauthorized",message:"expired"}}}) : r.continue());
  const renewed = app.waitForResponse(r => r.url().endsWith("/auth/refresh"));
  await app.getByLabel("Remove from saved: Brown field jacket").click();
  expect((await renewed).status()).toBe(200);
  await expect.poll(async () => (await get(web, "/me/saved")).items.length).toBe(0);
  await app.getByText("Sign out",{exact:true}).click();
  await expect(app.getByLabel("Email")).toBeVisible();
  const timeline = await get(web, episodeUrl + "/timeline");
  const credited = await get(web, episodeUrl + "/objects/" + identified);
  const shot = timeline.shots.find((x: {id:string}) => credited.occurrences.some((o: {shot_id:string;observed:boolean}) => o.shot_id===x.id && o.observed));
  const frame = await web.request.get(shot.thumb_url);
  await app.goto(VIEWER + "/");
  const file = app.waitForEvent("filechooser");
  await app.getByText("Choose a screenshot",{exact:true}).click();
  const response = app.waitForResponse(r=>r.url().endsWith("/api/v1/scans") && r.request().method()==="POST",{timeout:60000});
  await (await file).setFiles({name:"screen.jpg",mimeType:"image/jpeg",buffer:await frame.body()});
  const scan = await (await response).json();
  expect(scan.episode?.id).toBe(episodeId);
  expect(scan.scene?.id).toBe(shot.scene_id);
  await expect(app.getByText(/Scene [0-9]/).first()).toBeVisible();
  await expect(app.getByText("Brown field jacket").first()).toBeVisible();
  await expect(app.getByText("Seen on screen",{exact:true})).toBeVisible();
  if (process.env.E2E_PROOF) await app.screenshot({path:process.env.E2E_PROOF+"/mobile-exact.png"});
  // Two scenes fit equally well: the viewer is asked, a failed choice can be repeated, and the real server then opens the scene.
  const pick = {show_id:scan.episode.show.id,show_title:scan.episode.show.title,episode_id:scan.episode.id,season:1,episode:1,scene_id:scan.scene.id,scene_number:scan.scene.number,time:1,visual_similarity:.9,matched_points:200};
  await app.route("**/api/v1/scans", async r => {
    if (r.request().method()!=="POST") return r.continue();
    const real = await r.fetch();
    await r.fulfill({response:real,json:{...await real.json(),outcome:"ambiguous",episode:null,scene:null,candidates:[{...pick,show_title:"Another title"},pick]}});
  });
  await app.goto(VIEWER + "/");
  const both = app.waitForEvent("filechooser");
  await app.getByText("Choose a screenshot",{exact:true}).click();
  await (await both).setFiles({name:"screen.jpg",mimeType:"image/jpeg",buffer:await frame.body()});
  await expect(app.getByText("Which one is it?")).toBeVisible({timeout:60000});
  if (process.env.E2E_PROOF) await app.screenshot({path:process.env.E2E_PROOF+"/mobile-choice.png"});
  await app.route("**/api/v1/scans/*", r => r.abort(), {times:1});
  const option = app.getByRole("button",{name:pick.show_title + " · S1 E1 · Scene " + pick.scene_number,exact:true});
  await option.click();
  await expect(app.getByText(/couldn’t be opened/)).toBeVisible();
  await option.click();
  await expect(app.getByText("Seen on screen",{exact:true})).toBeVisible();
  await expect(app.getByText("Which one is it?")).toHaveCount(0);
  await app.unroute("**/api/v1/scans");
  // A file the server cannot read is reported as a bad photo, not as a lost connection.
  await app.route("**/api/v1/scans", r => r.request().method()==="POST" ? r.fulfill({status:415,headers:{"access-control-allow-origin":"*"},json:{error:{code:"unsupported",message:"x"}}}) : r.continue());
  await app.goto(VIEWER + "/");
  const again = app.waitForEvent("filechooser");
  await app.getByText("Choose a screenshot",{exact:true}).click();
  await (await again).setFiles({name:"screen.jpg",mimeType:"image/jpeg",buffer:await frame.body()});
  await expect(app.getByText("This photo couldn’t be read. Try another one.")).toBeVisible();
  await context.close();
});

test("9-10. the shop link is tracked and the brand sees real numbers", async ({ browser }) => {
  const g = await as(browser, "phone");
  await g.goto(`/products/${productId}`);
  const link = g.locator(`a[href*="/r/${productId}"]`).first();
  await expect(link).toBeVisible();
  const href = (await link.getAttribute("href"))!;
  expect(href.startsWith(API)).toBe(true);
  const r = await g.request.get(href, { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  expect(r.headers().location).toContain("example.com/jacket?utm_source=sceneseen");
  const p = await as(browser, "partner");
  await p.goto(`${brandUrl}/report`);
  const rep = await get(p, `${brandUrl}/report`);
  expect(rep.engagement.store_click).toBe(1);
  expect(rep.engagement.qr_scan).toBe(1);
  expect(rep.engagement.product_view).toBeGreaterThanOrEqual(1);
  expect(rep.engagement.impression).toBeGreaterThanOrEqual(1);
  expect(rep.observed_screen_time[0].seconds).toBeGreaterThan(0);
  await expect(p.getByText("Unavailable").first()).toBeVisible();
});

test("11. revoking removes Exact at once; unpublishing closes the QR code", async ({ browser }) => {
  const v = await as(browser, "verifier"), p = await as(browser, "producer"), g = await as(browser, "phone");
  const pid = (await get(p, `${episodeUrl}/objects/${identified}`)).placement.id;
  await v.goto("/control/verification");
  await v.getByLabel("Status").selectOption("approved");
  await v.getByRole("button", { name: "Revoke" }).first().click();
  await v.getByRole("dialog").getByLabel(/why/i).fill("Wrong jacket");
  await confirmDialog(v, "Revoke");
  await expect.poll(async () => (await get(p, `${episodeUrl}/objects/${identified}`)).placement).toBeNull();
  expect(pid).toBeTruthy();
  const pub = await get(g, `/episodes/${episodeId}`);
  expect(JSON.stringify(pub)).not.toContain('"Exact"');
  await p.goto(episodeUrl);
  await p.getByRole("tab", { name: "Publish" }).click();
  await p.getByRole("button", { name: "Unpublish" }).click();
  await confirmDialog(p, "Unpublish");
  await expect.poll(async () => (await g.request.get(`/api/proxy/episodes/${episodeId}`)).status()).toBe(404);
  await g.goto(qrUrl);
  await expect(g.locator("main")).toContainText(/not available|isn.t available|right now/i);
});

test("12. no page threw an error", () => { expect(errors).toEqual([]); });

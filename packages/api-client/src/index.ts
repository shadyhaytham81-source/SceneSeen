import type * as T from "./types";
export * from "./types";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: { field: string; message: string }[]) { super(message); this.name = "ApiError"; }
}
export interface ClientOptions {
  /** Where "/api/v1" lives. Browser code uses the Next.js proxy ("/api/proxy"); mobile and server code use the API address + "/api/v1". */
  baseUrl: string;
  getToken?: () => Promise<string | null> | string | null;
  /** Called once on a 401 when a token was sent. Return true after refreshing to retry. */
  onUnauthorized?: () => Promise<boolean>;
  fetch?: typeof fetch;
  timeoutMs?: number;
}
type Q = Record<string, string | number | boolean | null | undefined>;
const qs = (q?: Q) => {
  const e = Object.entries(q ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return e.length ? "?" + e.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&") : "";
};
const enc = encodeURIComponent;
/** Messages of fetch implementations (browsers, React Native, expo/fetch on iOS and Android) for a real network failure. */
const NETWORK = /network|internet|offline|could not connect|couldn.t connect|connection|timed out|timeout|unreachable|failed to fetch|load failed|host|socket|ECONN|ENOTFOUND|EAI_AGAIN/i;

export function createClient(o: ClientOptions) {
  const f = o.fetch ?? fetch;
  async function raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, retry = true, timeout = o.timeoutMs ?? 30000, signal?: AbortSignal): Promise<Response> {
    const token = await o.getToken?.();
    const isRaw = typeof FormData !== "undefined" && body instanceof FormData || typeof Blob !== "undefined" && body instanceof Blob;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    const stop = () => ctl.abort();
    if (signal?.aborted) ctl.abort(); else signal?.addEventListener("abort", stop);
    let r: Response;
    try {
      r = await f(o.baseUrl + path, { method, signal: ctl.signal, headers: { accept: "application/json", ...(body !== undefined && !isRaw ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : isRaw ? (body as BodyInit) : JSON.stringify(body) });
    } catch (e) {
      if (signal?.aborted) throw new ApiError(0, "cancelled", "Cancelled.");
      if (ctl.signal.aborted) throw new ApiError(0, "timeout", "The server took too long to answer.");
      // Only a real network failure is "no connection". A request that could not even be built (an unsupported body, a bug)
      // must say so: calling it a connection problem once hid a broken upload on iPhone for days.
      const msg = e instanceof Error ? e.message : String(e);
      if (!msg || NETWORK.test(msg)) throw new ApiError(0, "network", "No connection. Check your internet and try again.");
      throw new ApiError(0, "request_failed", `The request could not be sent (${msg.slice(0, 160)}).`);
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); }
    if (r.status === 401 && token && retry && o.onUnauthorized && (await o.onUnauthorized())) return raw(method, path, body, headers, false, timeout, signal);
    if (!r.ok) {
      let e: { code?: string; message?: string; fields?: { field: string; message: string }[] } = {};
      try { e = ((await r.json()) as { error?: typeof e }).error ?? {}; } catch { /* not JSON */ }
      throw new ApiError(r.status, e.code ?? "error", e.message ?? "Something went wrong. Please try again.", e.fields);
    }
    return r;
  }
  async function call<R>(method: string, path: string, body?: unknown, headers?: Record<string, string>, timeout?: number, signal?: AbortSignal): Promise<R> {
    const r = await raw(method, path, body, headers, true, timeout, signal);
    return (r.status === 204 ? undefined : await r.json()) as R;
  }
  const get = <R>(p: string, q?: Q) => call<R>("GET", p + qs(q));
  const post = <R>(p: string, b?: unknown) => call<R>("POST", p, b);
  const form = (name: string, file: unknown, extra: Record<string, string | undefined> = {}) => {
    const d = new FormData();
    d.append(name, file as Blob);
    for (const [k, v] of Object.entries(extra)) if (v !== undefined) d.append(k, v);
    return d;
  };
  const ep = (id: T.ID) => `/studio/episodes/${enc(id)}`;
  const br = (id: T.ID) => `/brand/${enc(id)}`;

  return {
    raw,
    auth: {
      register: (b: { email: string; password: string; name?: string }) => post<T.Session>("/auth/register", b),
      login: (b: { email: string; password: string }) => post<T.Session>("/auth/login", b),
      refresh: (refresh_token: string) => post<T.Session>("/auth/refresh", { refresh_token }),
      logout: (refresh_token: string) => post<void>("/auth/logout", { refresh_token }),
    },
    me: {
      get: () => get<T.Me>("/me"),
      update: (b: { name?: string; locale?: "en" | "ar" }) => call<T.Me>("PATCH", "/me", b),
      changePassword: (current_password: string, new_password: string) => post<void>("/me/password", { current_password, new_password }),
      remove: () => call<void>("DELETE", "/me"),
      setAvatar: (image: Blob) => call<T.Me>("PUT", "/me/avatar", form("image", image)),
      removeAvatar: () => call<T.Me>("DELETE", "/me/avatar"),
      applyOrganization: (b: { kind: T.OrgKind; name: string }) => post<{ id: T.ID; status: string }>("/organizations", b),
      acceptInvitation: (token: string) => post<{ id: T.ID; name: string; kind: T.OrgKind }>("/invitations/accept", { token }),
      saved: (q?: Q) => get<T.Page<T.Product>>("/me/saved", q),
      save: (id: T.ID, b?: { surface?: "web" | "mobile"; label?: T.Label }) => call<void>("PUT", `/me/saved/${enc(id)}`, b),
      unsave: (id: T.ID) => call<void>("DELETE", `/me/saved/${enc(id)}`),
      scans: (q?: Q) => get<T.Page<T.ScanSummary>>("/me/scans", q),
      deleteScan: (id: T.ID) => call<void>("DELETE", `/me/scans/${enc(id)}`),
    },
    discover: {
      home: () => get<T.Home>("/home"),
      shows: (q?: { q?: string; kind?: string; limit?: number; offset?: number }) => get<T.Page<T.Show>>("/shows", q),
      show: (slug: string) => get<T.ShowDetail>(`/shows/${enc(slug)}`),
      episode: (id: T.ID, surface?: T.Surface) => get<T.EpisodeDetail>(`/episodes/${enc(id)}`, { surface }),
      scene: (id: T.ID) => get<T.SceneDetail>(`/scenes/${enc(id)}`),
      products: (q?: { q?: string; type?: string; umbrella?: string; brand?: string; color?: string; min_price?: number; max_price?: number; sort?: "new" | "price" | "-price" | "title"; limit?: number; offset?: number }) => get<T.Page<T.Product>>("/products", q),
      product: (id: T.ID, q?: { surface?: T.Surface; episode_id?: T.ID; label?: T.Label }) => get<T.ProductDetail>(`/products/${enc(id)}`, q),
      facets: () => get<T.Facets>("/facets"),
      brands: (q?: { q?: string; seen?: boolean; limit?: number; offset?: number }) => get<T.Page<T.BrandSummary>>("/brands", q),
      brand: (slug: string) => get<T.BrandDetail>(`/brands/${enc(slug)}`),
      search: (q: string) => get<T.SearchResult>("/search", { q }),
      recommendations: (limit = 12) => get<{ reason: string; items: T.Product[] }>("/recommendations", { limit }),
      qr: (code: string) => get<T.QRTarget>(`/qr/${enc(code)}`),
      qrScanned: (code: string) => post<void>(`/qr/${enc(code)}/scan`),
      impressions: (b: { product_ids: T.ID[]; episode_id?: T.ID; scene_id?: T.ID; label?: T.Label; surface?: T.Surface }) => post<void>("/events/impressions", b),
      contact: (b: { topic: "viewer" | "brand" | "production" | "press" | "privacy"; name: string; email: string; message: string }) => post<{ ok: boolean }>("/contact", b),
    },
    scans: {
      /** image: File/Blob in a browser, {uri, name, type} in React Native. */
      create: (image: unknown, b: { kind?: "camera" | "screenshot" | "upload"; episode_id?: T.ID; surface?: "web" | "mobile" } = {}, signal?: AbortSignal, requestId?: string) =>
        call<T.Scan>("POST", "/scans", form("image", image, b as Record<string, string>), requestId ? { "x-request-id": requestId } : undefined, 60000, signal),
      get: (id: T.ID, token?: string | null) => call<T.Scan>("GET", `/scans/${enc(id)}`, undefined, token ? { "x-scan-token": token } : {}),
      choose: (id: T.ID, b: { episode_id: T.ID; scene_id?: T.ID | null }, token?: string | null) => call<T.Scan>("PATCH", `/scans/${enc(id)}`, b, token ? { "x-scan-token": token } : {}),
      /** Similar products for a cropped area of this scan's photo (`image` = the crop as a Blob/File). Guests send the scan's token. */
      region: (id: T.ID, image: unknown, b: { label?: string } = {}, token?: string | null, signal?: AbortSignal, requestId?: string) =>
        call<T.RegionResult>("POST", `/scans/${enc(id)}/region`, form("image", image, b), { ...(token ? { "x-scan-token": token } : {}), ...(requestId ? { "x-request-id": requestId } : {}) }, 30000, signal),
    },
    studio: {
      shows: (q?: Q) => get<T.Page<T.StudioShow>>("/studio/shows", q),
      createShow: (b: { org_id: T.ID; title: string; title_ar?: string; kind?: "series" | "movie"; synopsis?: string; year?: number; credit?: string }) => post<T.StudioShow>("/studio/shows", b),
      show: (id: T.ID) => get<T.StudioShowDetail>(`/studio/shows/${enc(id)}`),
      updateShow: (id: T.ID, b: Partial<Pick<T.Show, "title" | "title_ar" | "synopsis" | "year" | "credit">>) => call<T.Show>("PATCH", `/studio/shows/${enc(id)}`, b),
      poster: (id: T.ID, file: Blob) => call<T.Show>("PUT", `/studio/shows/${enc(id)}/poster`, form("image", file)),
      createEpisode: (showId: T.ID, b: { season: number; number: number; title?: string; release_at?: string | null }) => post<T.EpisodeLine>(`/studio/shows/${enc(showId)}/episodes`, b),
      episode: (id: T.ID) => get<T.StudioEpisode>(ep(id)),
      updateEpisode: (id: T.ID, b: { title?: string; release_at?: string | null }) => call<T.StudioEpisode>("PATCH", ep(id), b),
      grant: (id: T.ID, scope: T.GrantScope, b: { grantor: string; reference: string; valid_until?: string | null }) => call<unknown>("PUT", `${ep(id)}/rights/${scope}`, b),
      revokeGrant: (id: T.ID, scope: T.GrantScope) => call<void>("DELETE", `${ep(id)}/rights/${scope}`),
      /** Video bytes as the raw body. For progress use XMLHttpRequest against the same path. */
      videoPath: (id: T.ID, filename: string) => `${ep(id)}/video?filename=${enc(filename)}`,
      analyse: (id: T.ID) => post<T.Job>(`${ep(id)}/analyse`),
      refreshSimilar: (id: T.ID) => post<T.Job>(`${ep(id)}/similar`),
      uploads: (limit = 20) => get<{ items: T.RecentUpload[] }>("/studio/uploads", { limit }),
      jobs: (q?: Q) => get<T.Page<T.Job>>("/studio/jobs", q),
      job: (id: T.ID) => get<T.Job>(`/studio/jobs/${enc(id)}`),
      cancelJob: (id: T.ID) => post<T.Job>(`/studio/jobs/${enc(id)}/cancel`),
      retryJob: (id: T.ID) => post<T.Job>(`/studio/jobs/${enc(id)}/retry`),
      timeline: (id: T.ID) => get<T.Timeline>(`${ep(id)}/timeline`),
      renameScene: (id: T.ID, sceneId: T.ID, title: string) => call<unknown>("PATCH", `${ep(id)}/scenes/${enc(sceneId)}`, { title }),
      setBoundaries: (id: T.ID, boundaries: number[]) => call<T.Timeline>("PUT", `${ep(id)}/boundaries`, { boundaries }),
      objects: (id: T.ID, q?: { scene_id?: T.ID; review?: T.Review; category?: string; identified?: boolean; limit?: number; offset?: number }) => get<T.Page<T.Instance>>(`${ep(id)}/objects`, q),
      object: (id: T.ID, oid: T.ID) => get<T.InstanceDetail>(`${ep(id)}/objects/${enc(oid)}`),
      addObject: (id: T.ID, b: { shot_id: T.ID; type_id: string; box: number[]; label?: string }) => post<T.InstanceDetail>(`${ep(id)}/objects`, b),
      updateObject: (id: T.ID, oid: T.ID, b: { review?: T.Review; label?: string; type_id?: string }) => call<T.InstanceDetail>("PATCH", `${ep(id)}/objects/${enc(oid)}`, b),
      splitObject: (id: T.ID, oid: T.ID, occurrence_ids: T.ID[]) => post<{ original: T.InstanceDetail; new: T.InstanceDetail }>(`${ep(id)}/objects/${enc(oid)}/split`, { occurrence_ids }),
      mergeObjects: (id: T.ID, oid: T.ID, other_id: T.ID) => post<T.InstanceDetail>(`${ep(id)}/objects/${enc(oid)}/merge`, { other_id }),
      objectTypes: () => get<{ items: T.ObjectType[] }>("/studio/object-types"),
      searchProducts: (q?: { q?: string; type?: string; limit?: number }) => get<T.Page<T.ProductFull>>("/studio/products", q),
      submitPlacement: (id: T.ID, oid: T.ID, b: T.PlacementInput) => post<T.Placement>(`${ep(id)}/objects/${enc(oid)}/placements`, b),
      decidePlacement: (pid: T.ID, action: "approve" | "reject" | "revoke" | "dispute" | "withdraw", note = "") => post<T.Placement>(`/studio/placements/${enc(pid)}/${action}`, { note }),
      preview: (id: T.ID) => get<T.Preview>(`${ep(id)}/preview`),
      publish: (id: T.ID) => post<{ version: number; counts: { scenes: number; exact: number; objects: number } }>(`${ep(id)}/publish`),
      unpublish: (id: T.ID) => post<{ status: string }>(`${ep(id)}/unpublish`),
      rollback: (id: T.ID, version: number) => post<{ version: number }>(`${ep(id)}/rollback`, { version }),
      publications: (id: T.ID) => get<{ items: { version: number; created_at: string; counts: { scenes: number; exact: number; objects: number }; current: boolean }[] }>(`${ep(id)}/publications`),
      qrCodes: (showId: T.ID) => get<{ items: T.QRCode[] }>(`/studio/shows/${enc(showId)}/qr`),
      createQR: (showId: T.ID, b: { kind: T.QRCode["kind"]; episode_id?: T.ID; scene_id?: T.ID; campaign?: string }) => post<T.QRCode>(`/studio/shows/${enc(showId)}/qr`, b),
      revokeQR: (id: T.ID) => post<T.QRCode>(`/studio/qr/${enc(id)}/revoke`),
      exportPath: (id: T.ID, ext: "csv" | "json") => `${ep(id)}/export.${ext}`,
      evaluation: (id: T.ID) => get<T.Evaluation>(`${ep(id)}/evaluation`),
    },
    brand: {
      list: () => get<{ items: (T.Brand & { visible: boolean; org_id: T.ID })[] }>("/brand"),
      create: (b: { org_id: T.ID; name: string; description?: string; website?: string | null; price_tier?: "budget" | "mid" | "premium" | null }) => post<T.Brand>("/brand", b),
      get: (id: T.ID) => get<T.BrandWork>(br(id)),
      update: (id: T.ID, b: { name?: string; description?: string; website?: string | null; price_tier?: "budget" | "mid" | "premium" | null; visible?: boolean }) => call<T.BrandWork>("PATCH", br(id), b),
      logo: (id: T.ID, file: Blob) => call<T.Brand>("PUT", `${br(id)}/logo`, form("image", file)),
      products: (id: T.ID, q?: { q?: string; state?: "all" | "visible" | "hidden" | "unknown_type" | "no_image"; limit?: number; offset?: number }) => get<T.Page<T.BrandProduct>>(`${br(id)}/products`, q),
      product: (id: T.ID, pid: T.ID) => get<T.BrandProduct>(`${br(id)}/products/${enc(pid)}`),
      createProduct: (id: T.ID, b: T.ProductInput) => post<T.BrandProduct>(`${br(id)}/products`, b),
      updateProduct: (id: T.ID, pid: T.ID, b: T.ProductInput) => call<T.BrandProduct>("PUT", `${br(id)}/products/${enc(pid)}`, b),
      deleteProduct: (id: T.ID, pid: T.ID) => call<void>("DELETE", `${br(id)}/products/${enc(pid)}`),
      addImage: (id: T.ID, pid: T.ID, file: Blob) => call<T.BrandProduct>("POST", `${br(id)}/products/${enc(pid)}/images`, form("image", file)),
      removeImage: (id: T.ID, pid: T.ID, imageId: T.ID) => call<T.BrandProduct>("DELETE", `${br(id)}/products/${enc(pid)}/images/${enc(imageId)}`),
      importFile: (id: T.ID, file: Blob, format: "shopify" | "woocommerce" | "template", store_url?: string) => call<T.CatalogueImport>("POST", `${br(id)}/imports`, form("file", file, { format, store_url }), undefined, 120000),
      imports: (id: T.ID) => get<{ items: T.CatalogueImport[] }>(`${br(id)}/imports`),
      embed: (id: T.ID) => post<T.Job>(`${br(id)}/embed`),
      placements: (id: T.ID) => get<{ items: T.BrandPlacement[] }>(`${br(id)}/placements`),
      report: (id: T.ID, q?: { start?: string; end?: string; episode_id?: T.ID; product_id?: T.ID }) => get<T.BrandReport>(`${br(id)}/report`, q),
      reportCsvPath: (id: T.ID, q?: { start?: string; end?: string; episode_id?: T.ID; product_id?: T.ID }) => `${br(id)}/report.csv${qs(q)}`,
    },
    admin: {
      overview: (days = 30) => get<T.Overview>("/admin/overview", { days }),
      health: () => get<T.Health>("/admin/health"),
      users: (q?: { q?: string; role?: string; limit?: number; offset?: number }) => get<T.Page<T.AdminUser>>("/admin/users", q),
      updateUser: (id: T.ID, b: { role?: T.Me["role"]; active?: boolean }) => call<T.AdminUser>("PATCH", `/admin/users/${enc(id)}`, b),
      organizations: (q?: { status?: string; kind?: string; limit?: number; offset?: number }) => get<T.Page<T.Org>>("/admin/organizations", q),
      setOrganization: (id: T.ID, status: T.OrgRef["status"]) => call<T.Org>("PATCH", `/admin/organizations/${enc(id)}`, { status }),
      members: (id: T.ID) => get<T.Org>(`/admin/organizations/${enc(id)}/members`),
      setMember: (id: T.ID, email: string, role: T.OrgRef["role"]) => call<T.OrgWithInvitation>("PUT", `/admin/organizations/${enc(id)}/members`, { email, role }),
      removeMember: (id: T.ID, userId: T.ID) => call<void>("DELETE", `/admin/organizations/${enc(id)}/members/${enc(userId)}`),
      verification: (q?: { status?: "pending" | "disputed" | "approved" | "rejected" | "revoked"; limit?: number; offset?: number }) => get<T.Page<T.VerificationItem>>("/admin/verification", q),
      products: (q?: { q?: string; moderation?: string; limit?: number; offset?: number }) => get<T.Page<T.Product & { moderation: string; visible: boolean; url: string }>>("/admin/products", q),
      moderate: (id: T.ID, moderation: "pending" | "approved" | "rejected") => call<unknown>("PATCH", `/admin/products/${enc(id)}`, { moderation }),
      feature: (showId: T.ID, featured: boolean) => call<unknown>("PATCH", `/admin/shows/${enc(showId)}`, { featured }),
      episodes: (q?: { status?: string; limit?: number; offset?: number }) => get<T.Page<T.EpisodeLine & { status: T.EpisodeStatus; show: T.Show & { featured: boolean }; production: string }>>("/admin/episodes", q),
      jobs: (q?: { status?: string; limit?: number; offset?: number }) => get<T.Page<T.Job>>("/admin/jobs", q),
      audit: (q?: { action?: string; limit?: number; offset?: number }) => get<T.Page<T.AuditEntry>>("/admin/audit", q),
      messages: (q?: { handled?: boolean; limit?: number; offset?: number }) => get<T.Page<T.Message>>("/admin/messages", q),
      handleMessage: (id: T.ID) => post<void>(`/admin/messages/${enc(id)}/handled`),
      createClient: (b: { org_id: T.ID; name: string }) => post<{ id: T.ID; name: string; key: string; note: string }>("/admin/api-clients", b),
      clients: () => get<{ items: { id: T.ID; name: string; org_id: T.ID; active: boolean; created_at: string }[] }>("/admin/api-clients"),
      revokeClient: (id: T.ID) => call<void>("DELETE", `/admin/api-clients/${enc(id)}`),
    },
  };
}
export type Client = ReturnType<typeof createClient>;

/** Tracked link to the shop. */
export const storeLink = (apiOrigin: string, productId: string, o: { episode?: string; label?: T.Label; surface?: T.Surface } = {}) =>
  `${apiOrigin}/r/${enc(productId)}${qs({ e: o.episode, l: o.label, s: o.surface })}`;
export const timecode = (s: number) => {
  const t = Math.max(0, Math.floor(s)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(x).padStart(2, "0")}`;
};
export const money = (v: number | null, currency: string, locale = "en") =>
  v === null ? null : new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-EG", { style: "currency", currency, maximumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);
export const EVIDENCE: Record<T.EvidenceKind, string> = { stylist: "Confirmed by the stylist", production: "Confirmed by the production", brand: "Confirmed by the brand", manual: "Identified and approved by a verifier", scene_document: "From production documents" };
export { objectLabel, colorName, categoryName, typeName } from "./labels";

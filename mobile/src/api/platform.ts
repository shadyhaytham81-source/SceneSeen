import type { Scan, ScanCandidate, Product as SharedProduct, ProductDetail as Detail, Session } from '../../../packages/api-client/src/types';
import type { ItemResult, Product, ProductDetail } from './types';
import { baseUrl } from './config';
import { ApiError } from './error';

export const platform = process.env.EXPO_PUBLIC_PLATFORM === '1';
const auth = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
// Credentials are deliberately never written to AsyncStorage or included in scan history.
let session: Pick<Session, 'access_token' | 'refresh_token'> | null = null;
/**
 * Testing on a real phone: `scripts/preview.py --viewer` sets this so the phone may use the computer over the home Wi-Fi.
 * Development builds with local test accounts only; a hosted sign-in always needs https.
 */
const lanTest = __DEV__ && !auth && process.env.EXPO_PUBLIC_ALLOW_LAN === '1';
function safeTransport(url: string) {
  if (url.startsWith('https://')) return;
  if (__DEV__ && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) return;
  if (lanTest && /^http:\/\/(10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d+)?$/.test(url)) return;
  throw Error('Use a secure connection');
}
export const signedIn = () => session !== null;
/** Access tokens last minutes. One renewal at a time: each refresh token works once, and using it twice ends the sign-in. */
let renewing: Promise<void> | null = null;
async function renew(old: NonNullable<typeof session>) {
  const body = json({ refresh_token: old.refresh_token });
  let response: Response;
  if (auth && key) {
    safeTransport(auth);
    response = await fetch(auth + '/auth/v1/token?grant_type=refresh_token', { ...body, headers: { ...body.headers, apikey: key } });
  } else response = await fetch(baseUrl + '/api/v1/auth/refresh', body);
  if (session !== old) return; // signed out, or in as someone else, meanwhile
  if (response.ok) session = await response.json();
  else if (response.status < 500 && response.status !== 429) session = null; // really over; a busy server is not
}
async function call<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  safeTransport(baseUrl);
  const headers = new Headers(options.headers);
  const used = session;
  if (used) headers.set('Authorization', 'Bearer ' + used.access_token);
  const response = await fetch(baseUrl + '/api/v1' + path, { ...options, headers });
  if (response.status === 401 && used && retry) {
    if (session === used) await (renewing ??= renew(used).finally(() => { renewing = null; }));
    if (session && session !== used) return call<T>(path, options, false);
  }
  if (!response.ok) throw new ApiError(response.status);
  return response.status === 204 ? undefined as T : response.json();
}
function json(data: unknown, method = 'POST') {
  return { method, headers: {'Content-Type':'application/json'}, body: JSON.stringify(data) };
}
export async function login(email: string, password: string) {
  const data = json({email: email.trim(), password});
  if (auth) {
    safeTransport(auth);
    if (!key) throw Error('Missing public auth configuration');
    const res = await fetch(auth + '/auth/v1/token?grant_type=password', {...data, headers:{...data.headers, apikey:key}});
    if (!res.ok) throw new ApiError(res.status);
    session = await res.json();
  } else session = await call<Session>('/auth/login', data);
  try { await call('/me'); } catch (error) { session = null; throw error; }
}
export async function logout() {
  const old = session;
  session = null;
  if (!old) return;
  if (auth && key) {
    const res = await fetch(auth + '/auth/v1/logout?scope=local', {method:'POST',headers:{apikey:key, Authorization:'Bearer '+old.access_token}});
    if (!res.ok) throw Error('Sign out failed');
  } else await call('/auth/logout', json({refresh_token:old.refresh_token}));
}
export function product(p: SharedProduct): Product {
  return {id:p.id, title:p.title, category:p.category, image_url:p.image_url, price:p.price, brand_id:p.brand.id, brand_name:p.brand.name};
}
export async function savedProducts() {
  const result: Product[] = [];
  for (let offset=0; ; offset+=100) {
    const page = await call<{items:SharedProduct[];total:number}>('/me/saved?limit=100&offset='+offset);
    result.push(...page.items.map(product));
    if (offset+100 >= page.total) return result;
  }
}
export function save(id: string, remove=false) {
  return call<void>('/me/saved/'+encodeURIComponent(id),remove ? {method:'DELETE'} : json({surface:'mobile'},'PUT'));
}
export function results(scan: Scan): ItemResult[] {
  // A known scene's frame coordinates are not the coordinates of the phone photo.
  const scene = scan.scene?.objects ?? [];
  const sources = scene.length ? scene : scan.detected_items;
  return sources.map((o,i) => {
    const id = scan.id + ':' + i;
    const [x,y,right,bottom] = 'box' in o ? o.box : [0,0,1,1];
    const exact = 'exact' in o && o.exact?.label === 'Exact' && o.exact.verified_by && o.exact.product?.id ? [o.exact] : [];
    const matches = [...exact,...o.similar.filter(m => m.label==='Similar' && m.product.id!==exact[0]?.product.id)];
    return {item:{id,label:o.label,category:o.category,box:{x,y,w:right-x,h:bottom-y},scene:scan.scene?.number},
      matches:matches.map((m,n)=>({id:[m.label,scan.episode?.id ?? '',id,n].join(':'),label:m.label,rank:n+1,
        product:product(m.product),link:'/r/'+m.product.id+'?s=mobile'}))};
  });
}
/** Several scenes fit the photo equally well: the viewer picks. A guest's own scan is opened with the secret it came with. */
export type Choice = Pick<ScanCandidate,'show_title'|'season'|'episode'|'episode_id'|'scene_id'|'scene_number'>;
export type Choices = {scan:string; secret?:string; options:Choice[]};
export type Found = {items:ItemResult[];sceneNumber?:number;show?:string;choices?:Choices};
const found = (scan: Scan): Found => ({items:results(scan),sceneNumber:scan.scene?.number,show:scan.episode?.show.title});
export async function scanPlatform(form: FormData): Promise<Found> {
  form.append('surface','mobile');
  const scan = await call<Scan>('/scans',{method:'POST',body:form});
  if (scan.outcome !== 'ambiguous' || !scan.candidates.length) return found(scan);
  return {...found(scan),choices:{scan:scan.id,secret:scan.scan_token ?? undefined,options:scan.candidates}};
}
export async function choose(from: Choices, pick: Choice): Promise<Found> {
  const body = json({episode_id:pick.episode_id,scene_id:pick.scene_id},'PATCH');
  return found(await call<Scan>('/scans/'+from.scan,{...body,headers:{...body.headers,...(from.secret && {'x-scan-token':from.secret})}}));
}
export async function detail(id: string, match?: string): Promise<ProductDetail> {
  const [label, episode] = (match ?? '').split(':');
  const q = new URLSearchParams({surface:'mobile'});
  const store = new URLSearchParams({s:'mobile'});
  if (label==='Exact' || label==='Similar') {
    q.set('label',label.toLowerCase()); store.set('l',label.toLowerCase());
    if (episode) { q.set('episode_id',episode); store.set('e',episode); }
  }
  const d=await call<Detail>('/products/'+encodeURIComponent(id)+'?'+q);
  return {product:product(d),images:d.images,similar:d.more.map(product),link:d.store_path+'?'+store};
}

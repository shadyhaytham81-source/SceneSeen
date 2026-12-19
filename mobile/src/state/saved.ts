import { useSyncExternalStore } from 'react';
import { platform, savedProducts, save, login, logout, signedIn } from '@/api/platform';
import { ApiError } from '@/api/error';
import type { Product } from '@/api/types';
import { createStore } from './createStore';

const guest = createStore<Product[]>('sceneseen.saved.v1', []);
const listeners = new Set<() => void>();
let account: {items:Product[] | null; busy:boolean; message:string} = {items:null,busy:false,message:''};
function update(change: Partial<typeof account>) {
  account = {...account,...change};
  listeners.forEach(fn=>fn());
}
const subscribe = (fn:()=>void) => {listeners.add(fn); return ()=>{listeners.delete(fn)}};
export const useAccount = () => useSyncExternalStore(subscribe,()=>account,()=>account);
export const useDeviceSaved = guest.use;
export function useSaved() {
  const local = guest.use();
  return useAccount().items ?? local;
}
export function useIsSaved(id: string) {
  return useSaved().some(p=>p.id===id);
}
async function perform(work:()=>Promise<void>) {
  if (account.busy) return;
  update({busy:true,message:''});
  try { await work(); }
  catch {
    if (account.items && !signedIn()) update({items:null,message:'Your sign-in ended. Sign in again to see your saved products.'});
    else update({message:'Could not sync. Check your sign-in and connection, then try again.'});
  }
  finally { update({busy:false}); }
}
/** A refused sign-in says why: the wrong details, too many tries, or no connection (perform's own message). */
const refused = (status:number) => status === 429 ? 'Too many tries. Wait five minutes, then try again.'
  : [400,401,422].includes(status) ? 'The email or password is not correct.' : null;
export const connect = (email:string,password:string) => perform(async()=>{
  try { await login(email,password); }
  catch (error) {
    const message = error instanceof ApiError ? refused(error.status) : null;
    if (!message) throw error;
    return update({message});
  }
  try { update({items:await savedProducts()}); }
  catch (error) { await logout(); throw error; }
});
export const disconnect = () => perform(async()=>{update({items:null}); await logout();});
export const reload = () => perform(async()=>{if(account.items) update({items:await savedProducts()});});
export const importLocal = () => perform(async()=>{
  if (!account.items) return;
  let skipped=0;
  for (const p of guest.get()) {
    if (account.items.some(x=>x.id===p.id)) continue;
    try { await save(p.id); } catch { skipped++; }
  }
  update({items:await savedProducts(),message:skipped ? skipped+' unavailable. Device copies kept.' : 'Saved to your account. Device copies kept.'});
});
export function toggleSaved(product: Product) {
  if(platform && account.items) return perform(async()=>{
    await save(product.id,account.items!.some(p=>p.id===product.id));
    update({items:await savedProducts()});
  });
  if (!account.busy) guest.set(all=>all.some(p=>p.id===product.id) ? all.filter(p=>p.id!==product.id) : [product,...all]);
}

/** View Transitions around client navigation: progressive enhancement. Where unsupported (or reduced motion), navigation is the plain router call. */
type Transition = { ready?: Promise<unknown>; finished?: Promise<unknown>; updateCallbackDone?: Promise<unknown> };
type Doc = Document & { startViewTransition?: (cb: () => Promise<void> | void) => Transition | undefined };
let pending: (() => void) | null = null;
/** Called by the header when the pathname changes, so the new page is in the DOM before the transition's "after" snapshot. */
export const viewTransitionDone = () => { pending?.(); pending = null; };
export function navigateWithTransition(push: () => void): void {
  const d = document as Doc;
  if (!d.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return push();
  let pushed = false;
  const go = () => { if (!pushed) { pushed = true; push(); } };
  const t = d.startViewTransition(() => new Promise<void>((res) => { pending = res; go(); setTimeout(() => { pending?.(); pending = null; }, 1200); }));
  // The browser may skip a transition (hidden tab, another navigation): its promises then reject. That is not an error, and the navigation must still happen.
  t?.ready?.catch(() => {});
  t?.finished?.catch(() => {});
  t?.updateCallbackDone?.catch(() => {}).finally(go);
}

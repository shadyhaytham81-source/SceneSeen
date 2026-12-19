"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Building2, Clapperboard, LogOut, Plus, Settings, ShieldCheck, Tv } from "lucide-react";
import type { Me } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { signOut } from "@/lib/api";
import { useT } from "@/lib/site/lang-context";
import type { Key } from "@/lib/site/i18n";
import { initials, spaceOfPath, spacesFor, type Space } from "@/lib/work/spaces";

const ICON = { viewer: Tv, brand: Building2, production: Clapperboard, control: ShieldCheck } as const;
const LABEL: Record<Space["id"], Key> = { viewer: "acct.viewer", brand: "acct.brand", production: "acct.production", control: "acct.control" };

export function Avatar({ me, size = 32, className }: { me: Pick<Me, "name" | "email" | "avatar_url">; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  return me.avatar_url && !broken
    // eslint-disable-next-line @next/next/no-img-element -- signed, expiring link from the API
    ? <img src={me.avatar_url} alt="" width={size} height={size} style={style} onError={() => setBroken(true)} className={cx("shrink-0 rounded-full object-cover", className)} />
    : <span aria-hidden style={style} className={cx("grid shrink-0 place-items-center rounded-full bg-gold-deep font-semibold tracking-wide text-gold", className)}>{initials(me)}</span>;
}

function subline(s: Space, t: ReturnType<typeof useT>["t"]) {
  if (s.id === "viewer") return t("acct.viewerSub");
  if (s.id === "control") return t("acct.controlSub");
  const names = s.orgs.map((o) => (o.pending ? `${o.name} (${t("acct.pending")})` : o.name));
  if (s.asAdmin) return [t(s.id === "brand" ? "acct.allBrands" : "acct.allProductions"), ...names].join(" · ");
  return names.join(" · ");
}

/**
 * The one way to see and switch spaces: the same menu in the public header and in every workspace.
 * placement "down" opens below the trigger (site header), "up" above it (bottom of the workspace rail).
 */
export function AccountMenu({ me, placement = "down", showName = false }: { me: Me; placement?: "down" | "up"; showName?: boolean }) {
  const { t } = useT();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const spaces = spacesFor(me);
  const here = spaceOfPath(path) ?? (path === "/saved" || path === "/account" ? "viewer" : null);
  const admin = me.role === "admin";

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", click);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("mousedown", click); };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-controls={id} aria-label={t("acct.menu")} onClick={() => setOpen((o) => !o)}
        className={cx("flex min-h-11 items-center gap-2.5 rounded-full text-start transition-colors duration-150 hover:bg-text/[.06]", showName ? "w-full px-2" : "px-1")}>
        <span className="relative">
          <Avatar me={me} size={32} />
          {admin && <span className="absolute -bottom-1 -end-1 grid size-4 place-items-center rounded-full bg-gold text-gold-ink ring-2 ring-canvas"><ShieldCheck aria-hidden className="size-2.5" /></span>}
        </span>
        {showName && <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{me.name || me.email}</span>
          <span className="block truncate text-xs text-muted">{admin ? t("acct.admin") : me.email}</span></span>}
      </button>
      {open && (
        <div id={id} role="dialog" aria-label={t("acct.menu")}
          className={cx("acct-pop absolute z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-[20px] border border-hair bg-surface p-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,.8)]",
            placement === "down" ? "end-0 top-full mt-2" : "bottom-full start-0 mb-2")}>
          <div className="flex items-center gap-3 px-3 pb-3 pt-2">
            <Avatar me={me} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{me.name || me.email}</p>
              <p className="truncate text-xs text-muted">{me.email}</p>
            </div>
            {admin && <span className="rounded-full border border-gold/60 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[.14em] text-gold">{t("acct.admin")}</span>}
          </div>
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[.2em] text-muted">{t("acct.spaces")}</p>
          <ul className="grid gap-0.5">
            {spaces.map((s) => {
              const I = ICON[s.id];
              const cur = here === s.id;
              return (
                <li key={s.id}>
                  <Link href={s.href} aria-current={cur ? "page" : undefined}
                    className={cx("relative flex min-h-14 items-center gap-3 rounded-[14px] px-3 py-2 transition-colors duration-150 hover:bg-raised",
                      cur && "bg-raised before:absolute before:start-0 before:top-1/2 before:h-6 before:w-1 before:-translate-y-1/2 before:rounded-full before:bg-gold")}>
                    <I aria-hidden className={cx("size-[18px] shrink-0", cur ? "text-gold" : "text-muted")} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">{t(LABEL[s.id])}
                        {s.asAdmin && <span className="rounded-full bg-gold-deep px-1.5 text-[10px] font-semibold uppercase tracking-[.12em] text-gold">{t("acct.admin")}</span>}
                      </span>
                      <span className="block truncate text-xs text-muted">{subline(s, t)}</span>
                    </span>
                    {cur && <span className="sr-only">({t("acct.here")})</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
          {admin && <p className="mx-3 mt-2 rounded-[12px] bg-gold-deep/60 px-3 py-2 text-xs leading-relaxed text-text/85">{t("acct.adminNote")}</p>}
          <div className="mt-2 grid gap-0.5 border-t border-hair pt-2">
            {!admin && <Link href="/account#spaces" className="flex min-h-11 items-center gap-3 rounded-[14px] px-3 text-sm text-muted transition-colors hover:bg-raised hover:text-text"><Plus aria-hidden className="size-4" />{t("acct.addSpace")}</Link>}
            <Link href="/account" className="flex min-h-11 items-center gap-3 rounded-[14px] px-3 text-sm text-muted transition-colors hover:bg-raised hover:text-text"><Settings aria-hidden className="size-4" />{t("acct.settings")}</Link>
            <button type="button" onClick={async () => { await signOut(); router.replace("/"); router.refresh(); }}
              className="flex min-h-11 items-center gap-3 rounded-[14px] px-3 text-start text-sm text-muted transition-colors hover:bg-raised hover:text-text"><LogOut aria-hidden className="size-4" />{t("acct.signOut")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

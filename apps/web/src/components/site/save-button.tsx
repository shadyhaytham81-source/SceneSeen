"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { ApiError, type ID, type Label } from "@sceneseen/api-client";
import { Button, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useT } from "@/lib/site/lang-context";
import { useMaybeSignedIn } from "./session-hint";

/** One request for the saved list per page, shared by every save control on it. */
let savedIds: Promise<Set<string>> | null = null;
const none = Promise.resolve(new Set<string>());
const loadSaved = (maybe = true) => {
  if (!maybe) return none;                      // no session cookie: nothing can be saved yet, and asking would only answer 401
  if (savedIds) return savedIds;
  const pending = savedIds = api.me.saved({ limit: 100 })   /* the API's maximum (backend/routes/viewer.py); 200 was refused with 422 */.then((r) => new Set(r.items.map((p) => p.id))).catch(() => new Set<string>());
  void pending.finally(() => { if (savedIds === pending) savedIds = null; });
  return pending;
};

function useSave(id: ID, label?: Label) {
  const { t } = useT();
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const maybe = useMaybeSignedIn();
  useEffect(() => { let live = true; void loadSaved(maybe).then((s) => live && setSaved(s.has(id))); return () => { live = false; }; }, [id, maybe]);
  async function toggle() {
    setBusy(true); setMsg("");
    try {
      if (saved) await api.me.unsave(id); else await api.me.save(id, { surface: "web", label });
      setSaved(!saved); savedIds = null;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { setMsg(t("prod.signInSave")); router.push(`/sign-in?next=${encodeURIComponent(location.pathname)}`); }
      else setMsg((e as Error).message);
    } finally { setBusy(false); }
  }
  return { saved, busy, msg, toggle, t };
}

export function SaveButton({ id, label }: { id: ID; label?: Label }) {
  const { saved, busy, msg, toggle, t } = useSave(id, label);
  return (
    <div className="grid gap-1">
      <Button variant="secondary" busy={busy} aria-pressed={saved} onClick={toggle} className="!border-white/25">{saved ? <BookmarkCheck aria-hidden className="size-4" /> : <Bookmark aria-hidden className="size-4" />}{saved ? t("prod.saved") : t("prod.save")}</Button>
      <p role="status" className="text-sm text-muted">{msg}</p>
    </div>
  );
}
/** Icon-only, for cards. 44px target; the name says what it does. */
export function SaveIcon({ id, label, className }: { id: ID; label?: Label; className?: string }) {
  const { saved, busy, msg, toggle, t } = useSave(id, label);
  return (
    <button type="button" onClick={toggle} disabled={busy} aria-pressed={saved} aria-label={saved ? t("label.unsave") : t("label.save")} title={msg || undefined}
      className={cx("grid size-11 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:text-text aria-pressed:text-gold", className)}>
      {saved ? <BookmarkCheck aria-hidden className="size-5" /> : <Bookmark aria-hidden className="size-5" />}
    </button>
  );
}

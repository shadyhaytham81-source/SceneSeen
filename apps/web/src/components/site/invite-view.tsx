"use client";
import { useEffect, useState } from "react";
import { ApiError } from "@sceneseen/api-client";
import { Button, ErrorNote, btn } from "@/components/ui";
import { api } from "@/lib/api";

const KEY = "ss_invite";
/** The token sits in the URL fragment: it is never sent to a server log or a referrer. It waits here while the person signs in. */
export function InviteView() {
  const [token, setToken] = useState("");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; kind: string } | null>(null);
  useEffect(() => {
    const t = location.hash.slice(1) || (sessionStorage.getItem(KEY) ?? "");
    if (t) { sessionStorage.setItem(KEY, t); history.replaceState(null, "", location.pathname); }
    setToken(t);
    api.me.get().then(() => setSignedIn(true), () => setSignedIn(false));
  }, []);
  async function accept() {
    setBusy(true); setError(null);
    try { setDone(await api.me.acceptInvitation(token)); sessionStorage.removeItem(KEY); } catch (e) { setError(e instanceof ApiError ? e : new Error("Something went wrong. Please try again.")); } finally { setBusy(false); }
  }
  return (
    <div className="grid max-w-xl justify-items-start gap-4">
      <h1 className="title text-4xl">You are invited</h1>
      {done ? <><p>You have joined <strong>{done.name}</strong>.</p><a className={btn("primary")} href={done.kind === "brand" ? "/business" : "/studio"}>Open the workspace</a></>
        : !token ? <p>This invitation link is incomplete. Ask for a new one.</p>
        : signedIn === false ? <><p>Sign in, or create an account, with the e-mail address the invitation was made for.</p><div className="flex gap-3"><a className={btn("primary")} href="/sign-in?next=/invite">Sign in</a><a className={btn("secondary")} href="/register?next=/invite">Create account</a></div></>
        : <><p>Accept to join the organisation that invited you.</p><Button onClick={accept} busy={busy || signedIn === null}>Accept invitation</Button><ErrorNote error={error} /></>}
    </div>
  );
}

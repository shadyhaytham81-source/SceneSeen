import { spawn } from "node:child_process";
import { WEB } from "@/lib/config";
import { ownerSetupEnabled } from "@/lib/preview";
import { sameOrigin } from "@/lib/session";

/**
 * Creates the owner's personal all-access account on the LOCAL QA copy (scripts/local_account.py). Works once.
 * Guarded here (127.0.0.1 preview, QA-only flag, same-origin JSON) and again in the script (QA folder, local auth,
 * no external database, refuses existing e-mails). The password goes to the script on stdin, never in arguments or logs.
 */
export async function POST(req: Request) {
  if (!await ownerSetupEnabled() || !sameOrigin(req) || req.headers.get("origin") !== WEB || req.headers.get("sec-fetch-site") !== "same-origin" || req.headers.get("content-type") !== "application/json")
    return new Response(null, { status: 403 });
  let body: { email?: unknown; name?: unknown; password?: unknown };
  try { body = await req.json(); } catch { return Response.json({ ok: false, message: "Fill in e-mail and password." }, { status: 400 }); }
  const input = JSON.stringify({ email: String(body.email ?? ""), name: String(body.name ?? ""), password: String(body.password ?? "") });
  const repo = process.env.SCENESEEN_REPO!;
  const out = await new Promise<{ code: number | null; text: string }>((done) => {
    const p = spawn(process.env.SCENESEEN_PYTHON!, ["-B", "scripts/local_account.py"], {
      cwd: repo, stdio: ["pipe", "pipe", "ignore"], timeout: 60_000,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "", PYTHONPATH: repo, SCENESEEN_ENV: "development", SCENESEEN_VAR: process.env.SCENESEEN_VAR!,
        DATABASE_URL: "", AUTH_PROVIDER: "local", STORAGE: "local", SUPABASE_URL: "" } as unknown as NodeJS.ProcessEnv,
    });
    let text = "";
    p.stdout.on("data", (b: Buffer) => { text += b.toString(); });
    p.on("error", () => done({ code: -1, text: "" }));
    p.on("close", (code: number | null) => done({ code, text }));
    p.stdin.end(input);
  });
  const last = out.text.trim().split("\n").pop() ?? "";
  try {
    const r = JSON.parse(last) as { ok: boolean; email?: string; message?: string };
    return Response.json(r.ok ? { ok: true, email: r.email } : { ok: false, message: r.message }, { status: r.ok ? 201 : 409 });
  } catch {
    return Response.json({ ok: false, message: "The account could not be created. Check that the QA site is running, then try again." }, { status: 500 });
  }
}

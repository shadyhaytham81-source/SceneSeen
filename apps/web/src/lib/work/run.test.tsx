import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { ToastProvider, useRun } from "./context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("treats a successful call with no response body as success, and only a failure as undefined", async () => {
  let run!: ReturnType<typeof useRun>["run"];
  const Probe = () => { run = useRun().run; return null; };
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<ToastProvider><Probe /></ToastProvider>));
  let empty: unknown, body: unknown, failed: unknown = "unset";
  await act(async () => {
    empty = await run(async () => undefined);                     // 204, e.g. revoke a grant: callers must refresh
    body = await run(async () => ({ id: "x" }));
    failed = await run(async () => { throw new Error("refused"); });
  });
  expect(empty).toBe(true);
  expect(body).toEqual({ id: "x" });
  expect(failed).toBeUndefined();
  await act(async () => root.unmount());
});

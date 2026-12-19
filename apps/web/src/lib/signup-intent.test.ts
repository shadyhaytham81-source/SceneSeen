import { beforeEach, expect, test, vi } from "vitest";
import type { Me } from "@sceneseen/api-client";
import { rememberIntent, takeIntent } from "./signup-intent";

const me = (email: string, kinds: string[] = []) => ({ email, organizations: kinds.map((kind) => ({ kind })) }) as unknown as Me;
beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
});

test("the choice is used once", () => {
  rememberIntent("brand", "New@Example.com");
  expect(takeIntent(me("new@example.com"))).toBe("/for-brands#apply");
  expect(takeIntent(me("new@example.com"))).toBeNull();
});
test("another person on the same browser is not redirected, and the new account keeps its choice", () => {
  rememberIntent("production", "new@example.com");
  expect(takeIntent(me("other@example.com"))).toBeNull();
  expect(takeIntent(me("new@example.com"))).toBe("/for-productions#apply");
});
test("members, viewers and the older saved value go nowhere special", () => {
  rememberIntent("brand", "a@example.com");
  expect(takeIntent(me("a@example.com", ["brand"]))).toBeNull();
  rememberIntent("brand", "a@example.com"); rememberIntent("watch", "a@example.com");
  expect(takeIntent(me("a@example.com"))).toBeNull();
  localStorage.setItem("ss.signup-intent", "brand");
  expect(takeIntent(me("a@example.com"))).toBeNull();
});

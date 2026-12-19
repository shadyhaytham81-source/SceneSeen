"use client";
import { createContext, useContext, type ReactNode } from "react";

const Ctx = createContext(true);
/** False when the browser holds no session cookie at all: account-only requests (saved items) are then skipped instead of answered 401.
 *  A hint, not a permission: the API still decides every request. */
export const SessionHintProvider = ({ maybe, children }: { maybe: boolean; children: ReactNode }) => <Ctx.Provider value={maybe}>{children}</Ctx.Provider>;
export const useMaybeSignedIn = () => useContext(Ctx);

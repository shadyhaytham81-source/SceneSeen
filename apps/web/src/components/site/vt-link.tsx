"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps, MouseEvent } from "react";
import { navigateWithTransition } from "@/lib/site/vt";

/** A normal link that, on a plain click, navigates inside a View Transition so a picture can carry over to the next page. */
export function VtLink({ href, onClick, ...p }: ComponentProps<typeof Link>) {
  const router = useRouter();
  const url = typeof href === "string" ? href : null;
  return (
    <Link href={href} {...p} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(e);
      if (e.defaultPrevented || !url || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || p.target === "_blank") return;
      e.preventDefault(); navigateWithTransition(() => router.push(url));
    }} />
  );
}

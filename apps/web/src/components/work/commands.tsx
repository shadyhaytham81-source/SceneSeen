"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { cx } from "@/components/ui";
import { Modal } from "./kit";

type Command = { href: string; label: string; group: string };
export function Commands({ commands, onOpen }: { commands: Command[]; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const rows = commands.filter(c => (c.group + " " + c.label).toLowerCase().includes(query.trim().toLowerCase()));
  const active = Math.min(index, rows.length - 1);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (!open) return;
    onOpen();
    input.current?.focus();
  }, [open, onOpen]);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, query]);
  function close() { setOpen(false); setQuery(""); setIndex(0); }
  return <>
    <button type="button" aria-label="Search workspaces" className="work-find" onClick={() => setOpen(true)}><Search size={16} /><span>Find a page</span><kbd>⌘ K</kbd></button>
    <Modal title="Go to a workspace or page" open={open} onClose={close}>
      <input ref={input} role="combobox" aria-label="Find a workspace or page" aria-autocomplete="list" aria-expanded="true" aria-controls="work-commands" aria-activedescendant={active >= 0 ? "cmd-" + active : undefined} placeholder="Search pages and brands" className="min-h-12 w-full rounded-lg border border-hair bg-raised px-4" value={query} onChange={e => { setQuery(e.target.value); setIndex(0); }}
        onKeyDown={e => {
          e.stopPropagation();
          if (!rows.length || e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setIndex((active + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            close();
            router.push(rows[active].href);
          }
        }} />
      <div ref={list} id="work-commands" role="listbox" aria-label="Destinations" className="max-h-[50dvh] overflow-y-auto">
        {rows.map((c,i) => <Link prefetch={false} key={c.group + c.href} href={c.href} id={"cmd-" + i} role="option" aria-selected={active === i} tabIndex={-1} onClick={close} className={cx("flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-sm hover:bg-raised", active === i && "bg-gold-deep text-gold")}>{c.label}<span className="text-xs text-muted">{c.group}</span></Link>)}
      </div>
      {!rows.length && <p role="status">No pages found.</p>}
      <p className="text-xs text-muted">↑ ↓ Select · Enter Open · Esc Close</p>
    </Modal>
  </>;
}

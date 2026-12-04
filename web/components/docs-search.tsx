"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "../lib/cn";
import { HEADING_SELECTOR, headingAnchor } from "../lib/docs-headings";
import { docsGroups } from "./docs-nav";

// Full-text search over every docs page. The index is built in the browser the
// first time search opens, by fetching each page and splitting its <main> into
// heading sections, so it never drifts from what the pages actually say.

type Entry = {
  page: string;
  pageTitle: string;
  heading: string;
  href: string;
  text: string;
};

const pages = docsGroups
  .flatMap((g) => g.links)
  .filter((l) => l.href.startsWith("/docs"));

let indexPromise: Promise<Entry[]> | null = null;

function buildIndex(): Promise<Entry[]> {
  indexPromise ??= Promise.all(
    pages.map(async ({ href, label }) => {
      try {
        const res = await fetch(href);
        if (!res.ok) return [];
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        const main = doc.querySelector("main");
        return main ? splitSections(main, href, label) : [];
      } catch {
        return [];
      }
    }),
  ).then((all) => all.flat());
  return indexPromise;
}

function splitSections(main: Element, page: string, pageTitle: string): Entry[] {
  const entries: Entry[] = [];
  let current: Entry = { page, pageTitle, heading: pageTitle, href: page, text: "" };
  const walker = main.ownerDocument.createTreeWalker(main, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.currentNode;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (el.matches(HEADING_SELECTOR)) {
        entries.push(current);
        current = {
          page,
          pageTitle,
          heading: (el.textContent || "").trim(),
          href: `${page}#${headingAnchor(el)}`,
          text: "",
        };
      }
      continue;
    }
    const parent = node.parentElement;
    if (!parent || parent.closest(`${HEADING_SELECTOR}, h1, script, style`)) continue;
    current.text += ` ${node.textContent}`;
  }
  entries.push(current);
  return entries
    .map((e) => ({ ...e, text: e.text.replace(/\s+/g, " ").trim() }))
    .filter((e) => e.text || e.heading !== pageTitle);
}

function search(index: Entry[], query: string): { entry: Entry; snippet: string }[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored: { entry: Entry; score: number; snippet: string }[] = [];
  for (const entry of index) {
    const heading = entry.heading.toLowerCase();
    const title = entry.pageTitle.toLowerCase();
    const text = entry.text.toLowerCase();
    let score = 0;
    let ok = true;
    for (const term of terms) {
      if (heading.includes(term)) score += 10;
      else if (title.includes(term)) score += 4;
      else if (text.includes(term)) score += 1;
      else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    scored.push({ entry, score, snippet: snippetFor(entry.text, terms) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 12);
}

function snippetFor(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  const at = Math.min(...terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0));
  if (!Number.isFinite(at)) return text.slice(0, 140);
  const start = Math.max(0, at - 50);
  return (start > 0 ? "…" : "") + text.slice(start, start + 150) + (start + 150 < text.length ? "…" : "");
}

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return (
    <>
      {text.split(re).map((part, i) =>
        i % 2 === 1 ? <mark key={i} className="bg-accent/15 text-fg rounded-sm">{part}</mark> : part,
      )}
    </>
  );
}

export function DocsSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<Entry[] | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => (index ? search(index, query) : []), [index, query]);
  const terms = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query]);

  const show = useCallback(() => {
    setOpen(true);
    buildIndex().then(setIndex);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      go(results[active].entry.href);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="flex w-full items-center gap-2 border border-line bg-bg-subtle px-3 py-2 text-left font-sans text-sm text-fg-muted transition-colors duration-200 hover:border-fg-muted"
      >
        <Search size={15} aria-hidden />
        <span className="flex-1">Search docs</span>
        <kbd className="font-mono text-[11px]">⌘K</kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-200 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div role="dialog" aria-modal="true" aria-label="Search documentation" className="w-full max-w-[600px] border border-line bg-bg shadow-xl">
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search size={16} className="text-fg-muted" aria-hidden />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKey}
                placeholder="Search docs: resend verification, SMTP, client_id…"
                aria-label="Search docs"
                className="h-12 flex-1 bg-transparent font-sans text-[15px] text-fg outline-none placeholder:text-fg-muted"
              />
              <kbd className="font-mono text-[11px] text-fg-muted">Esc</kbd>
            </div>
            <ul ref={listRef} className="max-h-[60vh] overflow-y-auto">
              {!index && <li className="px-4 py-6 text-sm text-fg-muted">Loading docs…</li>}
              {index && query && results.length === 0 && (
                <li className="px-4 py-6 text-sm text-fg-muted">No results for “{query}”.</li>
              )}
              {index && !query && (
                <li className="px-4 py-6 text-sm text-fg-muted">Type to search every docs page and section.</li>
              )}
              {results.map(({ entry, snippet }, i) => (
                <li key={entry.href + i} data-i={i}>
                  <button
                    type="button"
                    onMouseMove={() => setActive(i)}
                    onClick={() => go(entry.href)}
                    className={cn(
                      "block w-full border-l-2 px-4 py-3 text-left",
                      i === active ? "border-accent bg-bg-subtle" : "border-transparent",
                    )}
                  >
                    <span className="block font-mono text-[11px] uppercase tracking-wider text-fg-muted">{entry.pageTitle}</span>
                    <span className="mt-0.5 block font-sans text-[15px] font-medium text-fg">
                      <Highlight text={entry.heading} terms={terms} />
                    </span>
                    {snippet && (
                      <span className="mt-1 block text-[13px] leading-[1.5] text-fg-muted">
                        <Highlight text={snippet} terms={terms} />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

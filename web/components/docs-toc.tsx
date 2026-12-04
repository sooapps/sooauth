"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "../lib/cn";
import { HEADING_SELECTOR, headingAnchor } from "../lib/docs-headings";

type Item = { id: string; text: string; level: 2 | 3 };

// "On this page" list built from the current page's h2/h3 headings. Headings
// without an id get one, so every section can be linked and searched.
export function DocsToc() {
  const pathname = usePathname();
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState<string>("");

  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    const headings = Array.from(main.querySelectorAll<HTMLElement>(HEADING_SELECTOR));
    const next: Item[] = [];
    const targets: HTMLElement[] = [];
    for (const h of headings) {
      const id = headingAnchor(h);
      if (!id) continue;
      if (!document.getElementById(id)) h.id = id;
      const target = document.getElementById(id)!;
      target.style.scrollMarginTop = "6rem";
      targets.push(target);
      next.push({ id, text: (h.textContent || "").trim(), level: h.tagName === "H3" ? 3 : 2 });
    }
    setItems(next);

    // Ids added above did not exist when the router tried to scroll to the
    // hash, so scroll once the new page has settled.
    const hashTimer = window.setTimeout(() => {
      if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    }, 60);

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-80px 0px -70% 0px" },
    );
    targets.forEach((t) => observer.observe(t));
    return () => {
      window.clearTimeout(hashTimer);
      observer.disconnect();
    };
  }, [pathname]);

  if (items.length < 2) return null;

  return (
    <nav aria-label="On this page" className="grid gap-1">
      <p className="pb-1 font-mono text-[11px] uppercase tracking-wider text-fg-muted">On this page</p>
      {items.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          className={cn(
            "border-l-2 py-1 font-sans text-[13px] leading-snug transition-colors duration-200",
            item.level === 3 ? "pl-6" : "pl-3",
            active === item.id ? "border-accent text-fg" : "border-transparent text-fg-muted hover:text-fg",
          )}
        >
          {item.text}
        </a>
      ))}
    </nav>
  );
}

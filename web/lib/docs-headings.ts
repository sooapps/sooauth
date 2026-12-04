// Shared by the "On this page" list and docs search, so both link to the same
// anchors. A heading's anchor is its own id, else the id of the section it
// heads, else a slug of its text.

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function headingAnchor(el: Element): string {
  if (el.id) return el.id;
  const section = el.closest("section[id]");
  if (section && section.querySelector("h2, h3") === el) return section.id;
  return slugify(el.textContent || "");
}

export const HEADING_SELECTOR = "h2, h3";

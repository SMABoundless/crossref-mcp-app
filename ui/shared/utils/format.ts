import type { OffsetPage, UpdateLevel, WorkOutput } from "../../../server/output-types";

export function formatNumber(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString("en-US");
}

/** The authors line of a work: the first few names, then "et al." */
export function formatAuthors(work: Pick<WorkOutput, "authors" | "author_count">, max: number = 3): string {
  if (work.author_count === 0) return "No author listed";
  const names = work.authors.slice(0, max).map((a) => a.name);
  return work.author_count > names.length ? `${names.join(", ")}, et al.` : names.join(", ");
}

/** "Nature 521(7553): 436-444" */
export function sourceText(work: Pick<WorkOutput, "container" | "volume" | "issue" | "pages">): string {
  const where = [work.volume, work.issue ? `(${work.issue})` : null].filter(Boolean).join("");
  const parts = [work.container, [where, work.pages].filter(Boolean).join(": ")].filter(Boolean);
  return parts.join(" ");
}

/** "1–20 of 1,234" */
export function pageRange(page: OffsetPage): string {
  return `${formatNumber(page.offset + 1)}–${formatNumber(page.offset + page.count)} of ${formatNumber(page.total)}`;
}

/** What each level of update is called on a badge. */
export const LEVEL_LABEL: Record<UpdateLevel, string> = {
  retracted: "Retracted",
  concern: "Expression of concern",
  corrected: "Corrected",
  updated: "Updated",
};

/** The badge class for a level: retractions in red, concerns in amber, the rest quiet. */
export const LEVEL_CLASS: Record<UpdateLevel, string> = {
  retracted: "status-bad",
  concern: "status-warn",
  corrected: "badge-quiet",
  updated: "badge-quiet",
};

const SOURCE_NAMES: Record<string, string> = { publisher: "the publisher", "retraction-watch": "Retraction Watch" };

/** "the publisher and Retraction Watch" */
export function sourcesText(sources: string[]): string {
  const names = sources.map((s) => SOURCE_NAMES[s] ?? s);
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** A share from 0 to 1 as a whole percentage. */
export function percent(v: number | null): string {
  return v == null ? "–" : `${Math.round(v * 100)}%`;
}

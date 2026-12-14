// Retractions, corrections and other notices.
//
// Crossref records them on both sides: a work carries `updated-by`, naming
// each notice issued against it, and a notice carries `update-to`, naming the
// work it is about. Each entry says who recorded it: the publisher, or
// Retraction Watch, whose database Crossref took over in 2023 and merges in.
// When both recorded the same notice, Crossref lists it twice; here it is
// one entry with both sources.
//
// An empty list proves nothing: a publisher may never have deposited the
// notice. That is said wherever the status is shown.
import type { UpdateLevel, UpdateOutput } from "../output-types.js";
import { dateString } from "./dates.js";

/** Crossref's type, tidied: lower case, underscores, and the misspellings seen in its data put right. */
export function updateType(raw: unknown): string {
  const type = String(raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const fixes: Record<string, string> = { retration: "retraction", retracion: "retraction", err: "erratum" };
  return fixes[type] ?? (type || "update");
}

const LEVELS: Record<string, UpdateLevel> = {
  retraction: "retracted",
  partial_retraction: "retracted",
  withdrawal: "retracted",
  removal: "retracted",
  expression_of_concern: "concern",
  correction: "corrected",
  erratum: "corrected",
  corrigendum: "corrected",
  addendum: "corrected",
  clarification: "corrected",
  corrected: "corrected",
  corrected_article: "corrected",
};

export function levelOf(type: string): UpdateLevel {
  return LEVELS[type] ?? "updated";
}

const LABELS: Record<string, string> = {
  retraction: "Retraction",
  partial_retraction: "Partial retraction",
  withdrawal: "Withdrawal",
  removal: "Removal",
  expression_of_concern: "Expression of concern",
  correction: "Correction",
  erratum: "Erratum",
  corrigendum: "Corrigendum",
  addendum: "Addendum",
  clarification: "Clarification",
  new_version: "New version",
  new_edition: "New edition",
};

export function updateLabel(type: string): string {
  if (LABELS[type]) return LABELS[type];
  const words = type.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Most serious first */
const RANK: Record<UpdateLevel, number> = { retracted: 0, concern: 1, corrected: 2, updated: 3 };

export function compareLevels(a: UpdateLevel, b: UpdateLevel): number {
  return RANK[a] - RANK[b];
}

/** The most serious level among the updates, or null when there are none. */
export function worstLevel(updates: UpdateOutput[]): UpdateLevel | null {
  let worst: UpdateLevel | null = null;
  for (const u of updates) if (worst === null || compareLevels(u.level, worst) < 0) worst = u.level;
  return worst;
}

/**
 * A work's `updated-by` or `update-to` list as notices: one entry per notice
 * and type whoever recorded it, most serious first, then oldest first.
 */
export function readUpdates(value: unknown): UpdateOutput[] {
  if (!Array.isArray(value)) return [];
  const merged = new Map<string, UpdateOutput>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const type = updateType(e.type);
    const doi = typeof e.DOI === "string" && e.DOI.trim() ? e.DOI.trim() : null;
    const date = dateString((e.updated as { "date-parts"?: unknown } | undefined)?.["date-parts"]);
    const source = typeof e.source === "string" && e.source.trim() ? e.source.trim().toLowerCase() : null;
    const key = `${type}|${doi?.toLowerCase() ?? ""}`;
    const had = merged.get(key);
    if (had) {
      if (source && !had.sources.includes(source)) had.sources.push(source);
      if (date && (!had.date || date < had.date)) had.date = date;
      continue;
    }
    merged.set(key, { type, label: updateLabel(type), level: levelOf(type), doi, date, sources: source ? [source] : [] });
  }
  for (const u of merged.values()) u.sources.sort();
  return [...merged.values()].sort((a, b) => compareLevels(a.level, b.level) || (a.date ?? "").localeCompare(b.date ?? ""));
}

const SOURCE_NAMES: Record<string, string> = { publisher: "the publisher", "retraction-watch": "Retraction Watch" };

/** "the publisher and Retraction Watch" */
export function sourcesText(sources: string[]): string {
  const names = sources.map(s => SOURCE_NAMES[s] ?? s);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** One line about a notice, for the model and for exports: "Retraction, 2021-12-15 (notice 10.x/y; recorded by the publisher)". */
export function updateLine(u: UpdateOutput, other: "notice" | "about" = "notice"): string {
  const facts = [u.doi ? `${other === "notice" ? "notice" : "about"} ${u.doi}` : null, u.sources.length > 0 ? `recorded by ${sourcesText(u.sources)}` : null].filter(Boolean);
  return `${u.label}${u.date ? `, ${u.date}` : ""}${facts.length > 0 ? ` (${facts.join("; ")})` : ""}`;
}

/** The word for a level, for headings and badges. */
export const LEVEL_WORDS: Record<UpdateLevel, string> = {
  retracted: "RETRACTED",
  concern: "EXPRESSION OF CONCERN",
  corrected: "Corrected",
  updated: "Updated",
};

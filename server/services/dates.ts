// Crossref gives dates as "date-parts": [[2015, 5, 28]], [[2015, 5]] or [[2015]],
// sometimes with nulls for a part it does not know.

/** "2015-05-28", "2015-05" or "2015"; null when there is no year. A part after an unknown one is left off. */
export function dateString(dateParts: unknown): string | null {
  const parts = Array.isArray(dateParts) && Array.isArray(dateParts[0]) ? (dateParts[0] as unknown[]) : null;
  if (!parts) return null;
  const out: string[] = [];
  for (const [i, raw] of parts.slice(0, 3).entries()) {
    const n = Number(raw);
    if (raw === null || raw === undefined || !Number.isInteger(n) || n <= 0) break;
    out.push(i === 0 ? String(n).padStart(4, "0") : String(n).padStart(2, "0"));
  }
  return out.length > 0 ? out.join("-") : null;
}

/** The date of one of a work's date fields (published, issued…), or null. */
export function fieldDate(item: Record<string, unknown>, field: string): string | null {
  const value = item[field] as { "date-parts"?: unknown } | undefined;
  return value && typeof value === "object" ? dateString(value["date-parts"]) : null;
}

/**
 * When a work came out: Crossref's `published` (the earlier of print and
 * online), then each of those, then `issued`, then `approved` (the only date
 * most dissertations and standards carry). `created`, when the DOI was
 * registered, is not a publication date and is not used.
 */
export function publicationDate(item: Record<string, unknown>): string | null {
  for (const field of ["published", "published-online", "published-print", "issued", "approved"]) {
    const date = fieldDate(item, field);
    if (date) return date;
  }
  return null;
}

export function yearOf(date: string | null): number | null {
  return date ? Number(date.slice(0, 4)) : null;
}

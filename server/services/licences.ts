// The licences a publisher deposits with a work: which are open, and from when.
import type { LicenceOutput } from "../output-types.js";
import { dateString } from "./dates.js";

/** "CC BY 4.0", "CC0" or "Public domain" for a Creative Commons address; null for any other. */
export function licenceLabel(url: string): string | null {
  const u = url.trim().toLowerCase();
  if (!u.includes("creativecommons.org/")) return null;
  if (/\/publicdomain\/zero\//.test(u)) return "CC0";
  if (/\/publicdomain\/mark\//.test(u)) return "Public domain";
  const m = u.match(/\/licen[sc]es\/([a-z-]+)(?:\/(\d+(?:\.\d+)?))?/);
  if (!m) return null;
  const kinds = m[1].split("-").filter(Boolean);
  if (kinds[0] !== "by") return null;
  return `CC ${kinds.map(k => k.toUpperCase()).join("-")}${m[2] ? ` ${m[2]}` : ""}`;
}

export function readLicences(value: unknown): LicenceOutput[] {
  if (!Array.isArray(value)) return [];
  const out: LicenceOutput[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const url = typeof e.URL === "string" ? e.URL.trim() : "";
    if (!url) continue;
    const version = typeof e["content-version"] === "string" ? e["content-version"] : null;
    const key = `${url}|${version ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = licenceLabel(url);
    out.push({ url, label, open: label !== null, version, start: dateString((e.start as { "date-parts"?: unknown } | undefined)?.["date-parts"]) });
  }
  return out;
}

/**
 * The open licence that covers the published version today, if there is one.
 * A licence for the accepted manuscript or for text mining only does not count,
 * and nor does one that starts after an embargo still running.
 */
export function openLicence(licences: LicenceOutput[], today: string = new Date().toISOString().slice(0, 10)): string | null {
  for (const l of licences) {
    if (!l.open || !l.label) continue;
    if (l.version && l.version !== "vor" && l.version !== "unspecified") continue;
    if (l.start && l.start > today) continue;
    return l.label;
  }
  return null;
}

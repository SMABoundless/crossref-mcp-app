// DOIs that Crossref does not hold. About one DOI in six is registered with
// another agency: DataCite (datasets, software, theses), mEDRA, JaLC, KISTI,
// CNKI and others. doi.org says which agency holds a DOI, and for most of them
// gives the record in CSL JSON, so a lookup can still say what the DOI is.
import { DOI_ORG } from "../constants.js";
import type { ForeignRecord } from "../output-types.js";
import { send } from "./client.js";
import { yearOf, dateString } from "./dates.js";
import { doiUrl } from "./dois.js";
import { first, plainText } from "./text.js";

/** The agency that registered each DOI, or null for a DOI that is not registered anywhere. */
export async function registrationAgencies(dois: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (dois.length === 0) return out;
  // Commas separate DOIs in this request, so a DOI with one is asked about on its own
  const groups = [dois.filter(d => !d.includes(",")), ...dois.filter(d => d.includes(",")).map(d => [d])].filter(g => g.length > 0);
  for (const group of groups) {
    const url = new URL(`${DOI_ORG}/ra/${group.map(d => doiUrl(d).slice(`${DOI_ORG}/`.length).replace(/,/g, "%2C")).join(",")}`);
    const { body } = await send(url, "single", { Accept: "application/json" }, [404]);
    let list: unknown;
    try {
      list = JSON.parse(body);
    } catch {
      continue;
    }
    if (!Array.isArray(list)) continue;
    for (const [i, entry] of list.entries()) {
      const doi = group[i] ?? String(entry?.DOI ?? "");
      const ra = typeof entry?.RA === "string" && entry.RA.trim() ? entry.RA.trim() : null;
      out.set(doi, ra);
    }
  }
  return out;
}

/** "Benjamin Ollomo", from a CSL name */
function cslName(n: unknown): string | null {
  if (!n || typeof n !== "object") return null;
  const p = n as Record<string, unknown>;
  const name = [plainText(p.given), plainText(p.family)].filter(Boolean).join(" ") || plainText(p.literal);
  return name || null;
}

/** A DOI's record from its own agency, in CSL JSON through doi.org. Null when it cannot be had. */
export async function foreignRecord(doi: string): Promise<ForeignRecord | null> {
  try {
    const reply = await send(new URL(doiUrl(doi)), "single", { Accept: "application/vnd.citationstyles.csl+json" }, [404, 406]);
    if (reply.status !== 200 || !/json/i.test(reply.contentType)) return null;
    const csl = JSON.parse(reply.body) as Record<string, unknown>;
    const parts = (csl.issued as { "date-parts"?: unknown } | undefined)?.["date-parts"];
    const title = first(csl.title) || null;
    return {
      title,
      authors: Array.isArray(csl.author) ? csl.author.map(cslName).filter((n): n is string => Boolean(n)) : [],
      year: yearOf(dateString(parts)),
      container: first(csl["container-title"]) || null,
      publisher: plainText(csl.publisher) || null,
      type: plainText(csl.type) || null,
      url: typeof csl.URL === "string" && /^https?:\/\//i.test(csl.URL) ? csl.URL : doiUrl(doi),
    };
  } catch {
    return null;
  }
}

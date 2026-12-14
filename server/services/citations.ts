// Formatted citations, from doi.org.
//
// doi.org formats a citation in any of about 2,700 CSL styles when asked with
// "Accept: text/x-bibliography; style=…" (content negotiation). It works for
// DataCite and other agencies' DOIs too, not only Crossref's. An unknown style
// is refused with 406; the list of styles it knows is then fetched once, to
// suggest names close to the one asked for.
import { COMMON_STYLES, STYLES_URL } from "../constants.js";
import type { CitationOutput, TextRun } from "../output-types.js";
import { errorMessage, send } from "./client.js";
import { doiUrl } from "./dois.js";
import { citationRuns, runsText } from "./text.js";

/** Short names people use for common styles, mapped to the names doi.org knows them by. */
const STYLE_ALIASES: Record<string, string> = {
  mla: "modern-language-association",
  ama: "american-medical-association",
  vancouver: "elsevier-vancouver",
  harvard: "harvard-cite-them-right",
  chicago: "chicago-author-date",
  acs: "american-chemical-society",
  asa: "american-sociological-association",
  apsa: "american-political-science-association",
  lancet: "the-lancet",
  turabian: "chicago-notes-bibliography",
  cse: "taylor-and-francis-council-of-science-editors-author-date",
};

/** A style as asked for ("MLA", "Vancouver ") as doi.org names it. */
export function styleId(style: string): string {
  const id = style.trim().toLowerCase().replace(/\s+/g, "-");
  return STYLE_ALIASES[id] ?? id;
}

export class UnknownStyleError extends Error {
  constructor(public readonly style: string, public readonly suggestions: string[]) {
    super(`doi.org has no citation style called "${style}".`);
    this.name = "UnknownStyleError";
  }
}

let styles: string[] | null = null;

/** Every style doi.org knows, fetched once. Empty when the list could not be had. */
export async function allStyles(): Promise<string[]> {
  if (styles) return styles;
  try {
    const { body } = await send(new URL(STYLES_URL), "single", { Accept: "application/json" });
    const list = JSON.parse(body) as unknown;
    if (Array.isArray(list)) styles = list.filter((s): s is string => typeof s === "string");
  } catch {
    // Suggestions are a help, not a need
  }
  return styles ?? [];
}

/** For the tests. */
export function resetStyles(list: string[] | null = null): void {
  styles = list;
}

/** Styles whose names hold every word of the one asked for, the shortest (most general) first. */
export function suggestStyles(style: string, known: string[], max = 8): string[] {
  const words = styleId(style).split(/[-_]+/).filter(w => w.length > 1);
  if (words.length === 0) return [];
  const common = new Set(COMMON_STYLES.map(s => s.id));
  return known
    .filter(s => words.every(w => s.includes(w)))
    .sort((a, b) =>
      Number(common.has(b)) - Number(common.has(a)) ||
      Number(b.startsWith(words[0])) - Number(a.startsWith(words[0])) ||
      a.length - b.length ||
      a.localeCompare(b))
    .slice(0, max);
}

/**
 * Clears what an empty field leaves in a citation: Crossref's records for some
 * journals carry an editor with no name, which MLA prints as "Nature, edited by , vol. 521".
 */
export function tidyRuns(runs: TextRun[]): TextRun[] {
  const EMPTY_EDITOR = /,?\s*(?:edited|ed\.|eds\.)\s+by\s*(?=[,.])/gi;
  return runs
    .map(r => {
      const text = r.text.replace(EMPTY_EDITOR, "");
      return text === r.text ? r : { ...r, text };
    })
    .filter(r => r.text.length > 0);
}

/**
 * One DOI's citation. A DOI doi.org does not know gives an error on that
 * citation alone; an unknown style throws UnknownStyleError, as it would fail
 * for every DOI.
 */
export async function formatCitation(doi: string, style: string, locale: string): Promise<CitationOutput> {
  const id = styleId(style);
  const url = new URL(doiUrl(doi));
  try {
    const reply = await send(url, "single", { Accept: `text/x-bibliography; style=${id}; locale=${locale}` }, [404, 406]);
    if (reply.status === 406) {
      if (/style/i.test(reply.body)) throw new UnknownStyleError(style, suggestStyles(style, await allStyles()));
      return { doi, text: null, runs: [], error: `doi.org cannot format this DOI as a citation (locale ${locale}).` };
    }
    if (reply.status === 404) return { doi, text: null, runs: [], error: "No such DOI is registered." };
    // A reply that is a web page means doi.org sent us to the publisher instead of formatting
    if (/text\/html/i.test(reply.contentType) && /<html/i.test(reply.body)) {
      return { doi, text: null, runs: [], error: "The agency that registered this DOI does not offer formatted citations." };
    }
    const runs = tidyRuns(citationRuns(reply.body.trim()));
    const text = runsText(runs);
    if (!text) return { doi, text: null, runs: [], error: "doi.org sent an empty citation." };
    return { doi, text, runs, error: null };
  } catch (e) {
    if (e instanceof UnknownStyleError) throw e;
    return { doi, text: null, runs: [], error: errorMessage(e, `DOI ${doi}`) };
  }
}

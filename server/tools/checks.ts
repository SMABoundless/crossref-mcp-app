import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { CHECK_MAX_REFERENCES, RETRACTION_CHECK_MAX, WORK_FIELDS } from "../constants.js";
import type {
  CheckedReference, CheckReferencesOutput, CheckRetractionsOutput, ReferenceVerdict, UpdateLevel, WorkOutput,
} from "../output-types.js";
import { registrationAgencies } from "../services/agencies.js";
import { crossrefGet, mailto } from "../services/client.js";
import { doiKey, normalizeDoi } from "../services/dois.js";
import { toBibtex } from "../services/export.js";
import { bestFit, fitOf, problemsWith, titleFit } from "../services/reference-check.js";
import { type InputReference, readReferences, significantWords, splitReferences } from "../services/reference-input.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";
import { fetchWork, keep, remember, worksByDoi } from "../services/store.js";
import { LEVEL_WORDS, updateLine } from "../services/updates.js";
import { boundedList, listWork, num, sourceLine, workBrief, workEntry, type CrossrefItem } from "../services/works.js";

const VERDICT_WORDS: Record<ReferenceVerdict, string> = {
  found: "FOUND",
  found_with_errors: "FOUND WITH ERRORS",
  not_found: "NOT FOUND",
  unverifiable: "CANNOT VERIFY",
};

/** Candidates a citation search looks through */
const SEARCH_ROWS = 5;
/** Characters of a reference kept for the view and the reply */
const REFERENCE_TEXT_MAX = 2000;

const plural = (n: number, one: string, many: string): string => `${num(n)} ${n === 1 ? one : many}`;

async function searchCitation(query: string): Promise<CrossrefItem[]> {
  const message = await crossrefGet<{ items?: CrossrefItem[] }>("/works", { "query.bibliographic": query, rows: SEARCH_ROWS, select: WORK_FIELDS });
  return message.items ?? [];
}

/**
 * Whether the work a reference's DOI leads to is the one it cites. The DOI
 * counts for a lot, so less is asked than of a search result: most of the
 * title, unless both the authors and the year say otherwise. A short title
 * ("Deep learning") is found inside many citations, so it must be there whole
 * and the author or the year must agree as well.
 */
export function doiConfirmed(item: CrossrefItem, ref: InputReference): boolean {
  const fit = fitOf(item, ref);
  if (fit.accepted) return true;
  const { score, size } = titleFit(item, ref);
  if (size >= 3) return score >= 0.6 && !(fit.author === false && fit.year === false);
  return score >= 0.99 && (fit.author === true || fit.year === true);
}

interface Context {
  byDoi: Map<string, CrossrefItem>;
  agencies: Map<string, string | null>;
}

/** Checks one reference. The works its DOI leads to, and the agencies of DOIs Crossref lacks, are looked up beforehand for all at once. */
async function checkOne(ref: InputReference, index: number, ctx: Context): Promise<{ result: CheckedReference; item: CrossrefItem | null }> {
  const result: CheckedReference = {
    index,
    text: ref.text.length > REFERENCE_TEXT_MAX ? `${ref.text.slice(0, REFERENCE_TEXT_MAX)}…` : ref.text,
    format: ref.format,
    key: ref.key,
    cited: ref.cited,
    verdict: "not_found",
    found_by: null,
    problems: [],
    notes: [],
    work: null,
    agency: null,
    bibtex: null,
  };
  const accept = (item: CrossrefItem, by: "doi" | "search", doiWork?: { doi: string; title: string } | null) => {
    result.work = listWork(item);
    result.found_by = by;
    result.problems = problemsWith(item, ref, doiWork);
    result.verdict = result.problems.length > 0 ? "found_with_errors" : "found";
    return { result, item };
  };

  let doiWork: { doi: string; title: string } | null = null;
  let doiUnregistered = false;
  const doi = ref.cited.doi;
  if (doi) {
    let item = ctx.byDoi.get(doiKey(doi)) ?? null;
    const agency = ctx.agencies.get(doi);
    // A DOI Crossref knows under another (a retired alias) is not in the batch reply
    if (!item && agency === "Crossref") item = await fetchWork(doi);
    if (item) {
      if (!ref.hasText) return accept(item, "doi");
      if (doiConfirmed(item, ref)) return accept(item, "doi");
      doiWork = { doi: String(item.DOI), title: listWork(item).title };
    } else if (agency && agency !== "Crossref") {
      result.agency = agency;
      result.verdict = "unverifiable";
      result.notes.push(`The DOI is registered with ${agency}, not Crossref, so Crossref cannot check it. crossref_doi_lookup shows what ${agency} records.`);
      return { result, item: null };
    } else {
      doiUnregistered = true;
      if (!ref.hasText) {
        result.problems.push({ field: "doi", cited: doi, crossref: null, note: `No agency has registered the DOI ${doi}: it may be mistyped or invented.` });
        return { result, item: null };
      }
    }
  }

  if (significantWords(ref.query).size < 3) {
    result.verdict = "unverifiable";
    result.notes.push("There is too little in this reference to search Crossref with.");
    return { result, item: null };
  }
  const best = bestFit(await searchCitation(ref.query), ref);
  if (best?.fit.accepted) {
    keep([best.item]);
    return accept(best.item, "search", doiWork);
  }
  result.verdict = "not_found";
  if (doiWork) result.notes.push(`Its DOI leads to a different work: “${doiWork.title}” (${doiWork.doi}).`);
  if (doiUnregistered && doi) result.problems.push({ field: "doi", cited: doi, crossref: null, note: `No agency has registered the DOI ${doi}: it may be mistyped or invented.` });
  if (best && best.fit.title >= 0.5) {
    result.work = listWork(best.item);
    const w = result.work;
    result.notes.push(`The nearest record in Crossref, which does not match closely enough: “${w.title}” (${[w.year, w.container].filter(Boolean).join(", ")}), DOI ${w.doi}.`);
  }
  result.notes.push("Not finding a reference in Crossref does not prove it is invented: books, reports, web pages and works from smaller publishers are often not registered there.");
  return { result, item: null };
}

function referenceEntry(r: CheckedReference): string {
  const lines = [`${r.index}. ${VERDICT_WORDS[r.verdict]}${r.key ? ` [${r.key}]` : ""} — ${r.text.length > 300 ? `${r.text.slice(0, 300)}…` : r.text}`];
  const w = r.work;
  if (w && (r.verdict === "found" || r.verdict === "found_with_errors")) {
    lines.push(`   Crossref: ${w.title} (${[w.year, sourceLine(w)].filter(Boolean).join(", ")}) — DOI ${w.doi}${r.found_by === "search" ? " (found by searching)" : ""}`);
    if (w.status === "retracted" || w.status === "concern") lines.push(`   **${LEVEL_WORDS[w.status]}**: ${w.updates.filter(u => u.level === w.status).map(u => updateLine(u)).join("; ")}`);
    else if (w.status === "corrected") lines.push(`   Corrected: ${w.updates.filter(u => u.level === "corrected").map(u => updateLine(u)).join("; ")}`);
  }
  for (const p of r.problems) lines.push(`   - ${p.note}`);
  for (const n of r.notes) lines.push(`   ${n}`);
  return lines.join("\n");
}

function referenceBrief(r: CheckedReference): string {
  const text = r.text.length > 120 ? `${r.text.slice(0, 120)}…` : r.text;
  const flag = r.work?.status === "retracted" || r.work?.status === "concern" ? ` — ${LEVEL_WORDS[r.work.status]}` : "";
  return `${r.index}. ${VERDICT_WORDS[r.verdict]}${flag} — ${text}${r.work && r.verdict.startsWith("found") ? ` — DOI ${r.work.doi}` : ""}`;
}

/** DOIs pasted in a list or a passage of text. */
function doisFrom(dois: string[] = [], text = ""): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const d of dois) {
    const found = normalizeDoi(d) ?? normalizeDoi(d.match(/10\.\d{4,9}\/[^\s"'<>]+/)?.[0]?.replace(/[.,;:)\]]+$/, "") ?? "");
    if (found) valid.push(found);
    else if (d.trim()) invalid.push(d.trim());
  }
  for (const m of text.matchAll(/10\.\d{4,9}\/[^\s"'<>]+/g)) {
    const d = normalizeDoi(m[0].replace(/[.,;:)\]]+$/, ""));
    if (d) valid.push(d);
  }
  const seen = new Set<string>();
  return { valid: valid.filter(d => (seen.has(doiKey(d)) ? false : (seen.add(doiKey(d)), true))), invalid };
}

export function registerCheckTools(server: McpServer): void {
  registerAppTool(server, "crossref_check_references", {
    title: "Check References",
    description: `Check a reference list against Crossref: is each reference a real work, and are its details right? Use it to catch invented or garbled references (common in AI-written text), mistyped DOIs, wrong years, journals and pages, and cited works that have been retracted.

Give the references in any mix: citations in any style (APA, Vancouver, MLA, Chicago, IEEE…), bare DOIs, BibTeX entries or RIS records. A whole reference list, .bib file or .ris file can be pasted as \`text\`: references are split at BibTeX entries, RIS records, blank lines or else lines.

Each reference gets a verdict:
  - found: Crossref has the work and the reference agrees with it
  - found_with_errors: Crossref has the work but the reference gets something wrong; each error is named (DOI, title, first author, year, journal, volume, issue, pages)
  - not_found: nothing in Crossref matches closely enough (the nearest record is given when one comes close)
  - unverifiable: too little to go on, or a DOI registered with another agency (DataCite, mEDRA…)
A matched work that has been retracted or is under an expression of concern is flagged. Each matched work also comes as a BibTeX entry made from Crossref's record, keeping a BibTeX reference's own key.

Not found does not prove a reference is invented: books, reports, web pages and many smaller publishers' works are not in Crossref.

Each reference without a DOI is one search: about a third of a second each with CROSSREF_MAILTO set, a second without.

Args:
  - references (string[], optional): up to ${CHECK_MAX_REFERENCES} references, one per entry
  - text (string, optional): a reference list, BibTeX file or RIS file, pasted whole

Returns: each reference with its verdict, the matching work, what it gets wrong, and a corrected BibTeX entry; counts of each verdict and of flagged works; all the corrected entries together.`,
    inputSchema: z.object({
      references: z.array(z.string().max(20_000)).max(CHECK_MAX_REFERENCES).optional().describe(`Up to ${CHECK_MAX_REFERENCES} references: citations, DOIs, BibTeX entries or RIS records`),
      text: z.string().max(500_000).optional().describe("A reference list, BibTeX file or RIS file, pasted whole"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/check-references.html" } },
  }, async ({ references, text }) => {
    try {
      const refs = [...readReferences(references ?? []), ...(text ? splitReferences(text) : [])];
      if (refs.length === 0) return toolError(new Error("Give the references to check, as references (a list) or text (a reference list, BibTeX or RIS file)."));
      if (refs.length > CHECK_MAX_REFERENCES) {
        return toolError(new Error(`That is ${num(refs.length)} references; one call checks up to ${CHECK_MAX_REFERENCES}. Split them into several calls.`));
      }
      const dois = [...new Set(refs.map(r => r.cited.doi).filter((d): d is string => Boolean(d)))];
      const byDoi = new Map<string, CrossrefItem>();
      let agencies = new Map<string, string | null>();
      if (dois.length > 0) {
        const { items, notFound } = await worksByDoi(dois);
        for (const item of items) byDoi.set(doiKey(String(item.DOI)), item);
        agencies = await registrationAgencies(notFound);
      }
      const checked: CheckedReference[] = [];
      const matched: { item: CrossrefItem; key: string | null; at: number }[] = [];
      for (const [i, ref] of refs.entries()) {
        const { result, item } = await checkOne(ref, i + 1, { byDoi, agencies });
        checked.push(result);
        if (item) matched.push({ item, key: result.key, at: i });
      }
      // Corrected entries, under the reference's own key where it had one, new keys clashing with none
      const taken: string[] = checked.map(c => c.key).filter((k): k is string => Boolean(k));
      for (const m of matched) {
        const entry = toBibtex([m.item], false, taken, [m.key]);
        const key = entry.match(/^@\w+\{([^,]+),/)?.[1];
        if (key) taken.push(key);
        checked[m.at].bibtex = entry;
      }
      const counts: Record<ReferenceVerdict, number> = { found: 0, found_with_errors: 0, not_found: 0, unverifiable: 0 };
      for (const c of checked) counts[c.verdict]++;
      const flagged: Record<UpdateLevel, number> = { retracted: 0, concern: 0, corrected: 0, updated: 0 };
      for (const c of checked) if (c.work?.status && c.verdict.startsWith("found")) flagged[c.work.status]++;
      remember(matched.map(m => m.item));
      const output: CheckReferencesOutput = {
        references: checked,
        counts,
        flagged,
        bibtex: checked.map(c => c.bibtex).filter(Boolean).join("\n\n"),
      };
      const head = [`Checked ${plural(checked.length, "reference", "references")} against Crossref: ${num(counts.found)} found, ${num(counts.found_with_errors)} found with errors, ${num(counts.not_found)} not found, ${num(counts.unverifiable)} could not be verified.`];
      const serious = (["retracted", "concern"] as const).filter(l => flagged[l] > 0).map(l => `${num(flagged[l])} ${l === "retracted" ? "retracted" : "under an expression of concern"}`);
      if (serious.length > 0) head.push(`**Cited works with problems: ${serious.join(", ")}.** They are marked below.`);
      if (counts.not_found > 0) head.push("Not found does not prove a reference is invented: books, reports, web pages and many smaller publishers' works are not in Crossref.");
      if (output.bibtex) head.push("Each work found comes with a BibTeX entry made from Crossref's record (in the view, and in the structured result).");
      if (!mailto() && refs.length > 10) head.push("Searches ran at Crossref's public rate (one a second). Setting CROSSREF_MAILTO makes checks about three times faster.");
      const body = boundedList(checked, { full: r => referenceEntry(r), brief: r => referenceBrief(r), more: "The view shows every reference." });
      return toolResult(`${head.join("\n")}\n\n${body}`, output);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_check_retractions", {
    title: "Check for Retractions",
    description: `Check a list of DOIs for retractions, expressions of concern, corrections and withdrawals, as Crossref records them from publishers and Retraction Watch. Fast: 50 DOIs to a request. Use it on a bibliography's DOIs, a review's included studies, or a reading list.

DOIs can be given as a list, or as text to pick them out of (a reference list, a .bib or .ris file, a page of notes).

Args:
  - dois (string[], optional): up to ${RETRACTION_CHECK_MAX} DOIs
  - text (string, optional): text containing DOIs

Returns: each work with any notice against it, most serious first in the reply; counts at each level; DOIs Crossref does not hold, with the agency that registered them. No notice does not prove a work was never retracted: not every publisher records them.`,
    inputSchema: z.object({
      dois: z.array(z.string().max(500)).max(RETRACTION_CHECK_MAX).optional().describe(`Up to ${RETRACTION_CHECK_MAX} DOIs`),
      text: z.string().max(500_000).optional().describe("Text to pick DOIs out of"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/check-retractions.html" } },
  }, async ({ dois, text }) => {
    try {
      const { valid, invalid } = doisFrom(dois, text);
      if (valid.length === 0) {
        return toolError(new Error(invalid.length > 0 ? `None of those is a DOI (e.g. 10.1038/nature14539): ${invalid.slice(0, 5).join(", ")}.` : "Give the DOIs to check, as dois (a list) or text containing them."));
      }
      if (valid.length > RETRACTION_CHECK_MAX) return toolError(new Error(`That is ${num(valid.length)} DOIs; one call checks up to ${RETRACTION_CHECK_MAX}.`));
      const { items, notFound } = await worksByDoi(valid);
      remember(items);
      const works: WorkOutput[] = items.map(listWork);
      const counts: Record<UpdateLevel | "none", number> = { retracted: 0, concern: 0, corrected: 0, updated: 0, none: 0 };
      for (const w of works) counts[w.status ?? "none"]++;
      const output: CheckRetractionsOutput = { checked: valid.length, works, not_found: notFound, invalid, counts };
      const head = [`Checked ${plural(valid.length, "DOI", "DOIs")}: ${num(works.length)} in Crossref.`];
      const parts = [
        counts.retracted > 0 ? `**${num(counts.retracted)} retracted**` : null,
        counts.concern > 0 ? `**${num(counts.concern)} under an expression of concern**` : null,
        counts.corrected > 0 ? `${num(counts.corrected)} corrected` : null,
        counts.updated > 0 ? `${num(counts.updated)} with another notice (such as a new version)` : null,
        `${num(counts.none)} with no notice recorded`,
      ].filter(Boolean);
      head.push(`${parts.join(", ")}.`);
      if (notFound.length > 0) {
        const agencies = notFound.length <= 100 ? await registrationAgencies(notFound) : new Map<string, string | null>();
        const elsewhere = notFound.filter(d => agencies.get(d) && agencies.get(d) !== "Crossref");
        const nowhere = notFound.filter(d => agencies.has(d) && !agencies.get(d));
        const lines = [`${plural(notFound.length, "DOI is", "DOIs are")} not in Crossref, so not checked:`];
        if (elsewhere.length > 0) lines.push(`  registered with another agency: ${elsewhere.map(d => `${d} (${agencies.get(d)})`).join(", ")}`);
        if (nowhere.length > 0) lines.push(`  not registered anywhere (mistyped?): ${nowhere.join(", ")}`);
        const unknown = notFound.filter(d => !agencies.has(d));
        if (unknown.length > 0) lines.push(`  ${unknown.join(", ")}`);
        head.push(lines.join("\n"));
      }
      if (invalid.length > 0) head.push(`Not DOIs, so skipped: ${invalid.slice(0, 10).join(", ")}${invalid.length > 10 ? ` and ${num(invalid.length - 10)} more` : ""}.`);
      // A work with notices against it is not called a notice, whatever else its record says (some publishers' records point both ways)
      const notices = works.filter(w => w.update_to.length > 0 && !w.status);
      if (notices.length > 0) head.push(`${plural(notices.length, "DOI is itself a notice", "DOIs are themselves notices")} (a retraction or correction notice, not the work it is about): ${notices.map(w => w.doi).join(", ")}.`);
      head.push("No notice does not prove a work was never retracted or corrected: not every publisher records them.");
      const order: (UpdateLevel | null)[] = ["retracted", "concern", "corrected", "updated"];
      const flaggedWorks = works.filter(w => w.status).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
      const body = flaggedWorks.length > 0
        ? boundedList(flaggedWorks, { full: workEntry, brief: workBrief, more: "The view shows every work." })
        : "";
      return toolResult(`${head.join("\n\n")}${body ? `\n\nWorks with a notice:\n\n${body}` : ""}`, output);
    } catch (error) {
      return toolError(error);
    }
  });
}

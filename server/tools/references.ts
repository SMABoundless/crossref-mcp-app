import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { ReferenceOutput, ReferencesOutput, UpdateLevel } from "../output-types.js";
import { doiKey, normalizeDoi } from "../services/dois.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";
import { fetchWork, remember, worksByDoi } from "../services/store.js";
import { plainText } from "../services/text.js";
import { LEVEL_WORDS, updateLine } from "../services/updates.js";
import { authorsLine, boundedList, listWork, num, sourceLine, toWork, type CrossrefItem } from "../services/works.js";
import { DoiSchema } from "./schemas.js";

/** A reference's text: as the publisher deposited it, or put together from its parts. */
export function referenceText(ref: CrossrefItem): string {
  const unstructured = plainText(ref.unstructured);
  if (unstructured) return unstructured;
  const author = plainText(ref.author);
  const year = plainText(ref.year);
  const title = plainText(ref["article-title"]) || plainText(ref["volume-title"]) || plainText(ref["series-title"]);
  const journal = plainText(ref["journal-title"]);
  const where = [plainText(ref.volume), ref.issue ? `(${plainText(ref.issue)})` : ""].join("");
  const page = plainText(ref["first-page"]);
  const source = [journal, [where, page].filter(Boolean).join(", ")].filter(Boolean).join(" ");
  const head = [author, year ? `(${year})` : ""].filter(Boolean).join(" ");
  const parts = [head, title, source].filter(Boolean).map(p => p.replace(/\.$/, ""));
  if (parts.length > 0) return `${parts.join(". ")}.`;
  return ref.DOI ? `DOI ${ref.DOI}` : "No details deposited";
}

export function toReferences(refs: CrossrefItem[]): ReferenceOutput[] {
  return refs.map((ref, i) => {
    const doi = typeof ref?.DOI === "string" ? normalizeDoi(ref.DOI) ?? ref.DOI : null;
    return {
      index: i + 1,
      text: referenceText(ref ?? {}),
      doi,
      doi_asserted_by: plainText(ref?.["doi-asserted-by"]) || null,
      year: plainText(ref?.year) || null,
      work: null,
    };
  });
}

const FLAG_WORDS = LEVEL_WORDS;

function referenceEntry(r: ReferenceOutput, _index: number): string {
  const lines = [`${r.index}. ${r.text}`];
  if (r.doi) lines.push(`   DOI: ${r.doi}${r.doi_asserted_by === "crossref" ? " (matched by Crossref)" : ""}`);
  const w = r.work;
  if (w?.status) {
    lines.push(`   ${FLAG_WORDS[w.status]}: ${w.updates.map(u => updateLine(u)).join("; ")}`);
  }
  return lines.join("\n");
}

function referenceBrief(r: ReferenceOutput, _index: number): string {
  const flag = r.work?.status === "retracted" || r.work?.status === "concern" ? `${FLAG_WORDS[r.work.status]} — ` : "";
  const text = r.text.length > 160 ? `${r.text.slice(0, 160)}…` : r.text;
  return `${r.index}. ${flag}${text}${r.doi ? ` — DOI ${r.doi}` : ""}`;
}

export function registerReferenceTools(server: McpServer): void {
  registerAppTool(server, "crossref_references", {
    title: "List a Work's References",
    description: `The reference list of a work, as its publisher deposited it with Crossref, with each cited work checked for retractions, expressions of concern and corrections. Use it to check a paper's bibliography, or to follow its references (backward citation searching).

Crossref has a reference list only where the publisher deposited one and made it open; most major publishers do. Crossref does not list the works that cite a work (only how many there are).

Args:
  - doi (string): the work's DOI
  - check_status (boolean): look up every cited DOI for retractions and corrections (default true). Costs about one request per 50 references.

Returns: each reference with its DOI where known, flagged when the cited work has been retracted or is under an expression of concern, and counts of each.`,
    inputSchema: z.object({
      doi: DoiSchema,
      check_status: z.boolean().default(true).describe("Look up cited DOIs for retractions and corrections (default true)"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/references.html" } },
  }, async ({ doi: given, check_status }) => {
    try {
      const doi = normalizeDoi(given);
      if (!doi) return toolError(new Error(`"${given}" is not a DOI, e.g. 10.1038/nature14539.`));
      const item = await fetchWork(doi);
      if (!item) return toolError(new Error(`Crossref has no record of the DOI ${doi}. crossref_doi_lookup says whether another agency registered it.`));
      const work = toWork(item);
      const references = toReferences(Array.isArray(item.reference) ? item.reference : []);
      const dois = [...new Set(references.map(r => r.doi).filter((d): d is string => Boolean(d)))];
      const flagged: Record<UpdateLevel, number> = { retracted: 0, concern: 0, corrected: 0, updated: 0 };
      let notInCrossref = 0;
      if (check_status && dois.length > 0) {
        const { items, notFound } = await worksByDoi(dois);
        notInCrossref = notFound.length;
        const byKey = new Map(items.map(i => [doiKey(String(i.DOI)), listWork(i)]));
        for (const r of references) {
          if (r.doi) r.work = byKey.get(doiKey(r.doi)) ?? null;
        }
        for (const w of byKey.values()) if (w.status) flagged[w.status]++;
        // The cited works become the latest list, so "export these" exports them
        remember(items);
      }
      const output: ReferencesOutput = {
        work: { doi: work.doi, title: work.title, year: work.year, container: work.container, authors: authorsLine(work, 3) },
        references,
        with_doi: references.filter(r => r.doi).length,
        checked: check_status && dois.length > 0,
        not_in_crossref: notInCrossref,
        flagged,
      };
      const head = [`References of: ${work.title} (${[work.year, sourceLine(work)].filter(Boolean).join(", ")}) — DOI ${work.doi}`];
      if (references.length === 0) {
        head.push(work.references_count > 0
          ? `Crossref counts ${num(work.references_count)} references, but the publisher has not made the list open.`
          : "The publisher has not deposited a reference list with Crossref.");
        return toolResult(head.join("\n"), output);
      }
      head.push(`${num(references.length)} references; ${num(output.with_doi)} with a DOI.`);
      if (output.checked) {
        const serious = (["retracted", "concern"] as const).filter(l => flagged[l] > 0).map(l => `${num(flagged[l])} ${l === "retracted" ? "retracted" : "under an expression of concern"}`);
        head.push(serious.length > 0 ? `**Cited works with problems: ${serious.join(", ")}.** They are marked below.` : "None of the cited works with a Crossref DOI is retracted or under an expression of concern, as far as Crossref records.");
        if (flagged.corrected > 0) head.push(`${num(flagged.corrected)} cited work${flagged.corrected === 1 ? " has" : "s have"} a correction.`);
        if (notInCrossref > 0) head.push(`${num(notInCrossref)} cited DOI${notInCrossref === 1 ? " is" : "s are"} not in Crossref (registered with another agency, or mistyped), so not checked.`);
        head.push("Absence of a notice does not prove a work was never retracted: not every publisher records them.");
      }
      const body = boundedList(references, { full: referenceEntry, brief: referenceBrief, more: "The view shows every reference." });
      return toolResult(`${head.join("\n")}\n\n${body}`, output);
    } catch (error) {
      return toolError(error, `DOI ${given}`);
    }
  });
}

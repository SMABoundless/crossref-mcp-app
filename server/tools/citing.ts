import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { CITING_DEFAULT_ROWS, CITING_MAX_ROWS } from "../constants.js";
import type { CitingItem, CitingNotice, CitingWorksOutput } from "../output-types.js";
import { citingWorks } from "../services/citing.js";
import { normalizeDoi } from "../services/dois.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";
import { fetchWork } from "../services/store.js";
import { boundedList, num, sourceLine, workBrief, workEntry } from "../services/works.js";
import { DoiSchema } from "./schemas.js";

const PERIOD_WORDS = { before: "before", after: "after", unclear: "too close to tell" } as const;

function noticeLines(n: CitingNotice): string[] {
  const what = n.level === "retracted" ? "retraction" : "expression of concern";
  const lines = [
    `This work has a ${n.label.toLowerCase()}, dated ${n.date}${n.doi ? ` (notice ${n.doi})` : ""}. Citing works by publication date:`,
    `- before the ${what}: ${num(n.before)}`,
    `- after it: ${num(n.after)}, of which ${num(n.a_year_on)} a year or more after`,
  ];
  if (n.unclear > 0) lines.push(`- dated only to the ${what}'s year or month, so not placeable: ${num(n.unclear)}`);
  if (n.undated > 0) lines.push(`- undated: ${num(n.undated)}`);
  lines.push(`A work published soon after the ${what} was often written before it, so those a year or more after say most about citing a ${n.level === "retracted" ? "retracted" : "questioned"} work. Citing it is not always wrong: a work may cite it to discuss the ${what}.`);
  return lines;
}

function plainLine(c: CitingItem, index: number): string {
  const id = c.doi ? `DOI ${c.doi} (not in Crossref)` : c.ids.join(", ") || "no identifier";
  return `${index}. ${id}${c.date ? `, ${c.date}` : ""}`;
}

function marks(c: CitingItem): string {
  const m = [c.period ? `cited ${PERIOD_WORDS[c.period]} the notice` : null, c.author_self ? "self-citation (shared author)" : null, c.journal_self ? "same journal" : null].filter(Boolean);
  return m.length > 0 ? ` [${m.join("; ")}]` : "";
}

export function citingText(d: CitingWorksOutput): string {
  const w = d.work;
  const head = [`Works citing: ${w.title} (${[w.year, sourceLine(w)].filter(Boolean).join(", ")}) — DOI ${w.doi}`];
  if (d.total === 0) {
    head.push(`OpenCitations lists no works citing this one. Crossref counts ${num(d.crossref_count)}. OpenCitations reads the references publishers and others deposit openly, so works whose references are closed are missing from it.`);
    return head.join("\n");
  }
  head.push(`OpenCitations lists ${num(d.total)} citing works (${num(d.with_doi)} with a DOI); Crossref counts ${num(d.crossref_count)}. The two differ because each reads a different set of deposited references.`);
  const self = [d.self_author > 0 ? `${num(d.self_author)} share an author` : null, d.self_journal > 0 ? `${num(d.self_journal)} are in the same journal` : null].filter(Boolean);
  if (self.length > 0) head.push(`Self-citations: ${self.join("; ")}.`);
  const recent = d.by_year.slice(-10).map(v => `${v.value}: ${num(v.count)}`).join(" · ");
  if (recent) head.push(`By year: ${recent}`);
  if (d.notice) head.push("", ...noticeLines(d.notice));
  const which = d.period === "all" ? "" : ` published ${PERIOD_WORDS[d.period]} the notice`;
  head.push("", `## Citing works${which}, ${d.sort} first (${num(d.page.offset + 1)}–${num(d.page.offset + d.page.count)} of ${num(d.page.total)})`);
  const flagged = d.citing.filter(c => c.work?.status === "retracted" || c.work?.status === "concern").length;
  if (flagged > 0) head.push(`${num(flagged)} on this page ${flagged === 1 ? "is itself" : "are themselves"} retracted or under an expression of concern.`);
  const list = boundedList(d.citing, {
    first: d.page.offset + 1,
    full: (c, i) => (c.work ? `${workEntry(c.work, i)}${marks(c) ? `\n${marks(c).trim()}` : ""}` : plainLine(c, i)),
    brief: (c, i) => (c.work ? `${workBrief(c.work, i)}${marks(c)}` : plainLine(c, i)),
    more: "The view shows every citing work on this page.",
  });
  const tail = d.page.next !== null ? `\n\nMore: offset ${d.page.next}.` : "";
  return `${head.join("\n")}\n\n${list}${tail}`;
}

export function registerCitingTools(server: McpServer): void {
  registerAppTool(server, "crossref_citing_works", {
    title: "Find Citing Works",
    description: `The works that cite a work, from OpenCitations (Crossref counts citing works but does not list them). Each citing work with a Crossref DOI comes with its record and its own retraction status.

For a retracted work, or one under an expression of concern, the citing works are counted before and after the notice, and can be listed for either side: use it to see whether a retracted paper is still being cited, and by whom.

Args:
  - doi (string): the cited work's DOI
  - period ("all" | "before" | "after" | "unclear"): for a work with a notice, which citing works to list (default all)
  - sort ("newest" | "oldest"): by the citing work's publication date (default newest)
  - rows (number): citing works per page (1-${CITING_MAX_ROWS}, default ${CITING_DEFAULT_ROWS})
  - offset (number): citing works to skip, for the next page

Returns: how many works cite it, by year, self-citations, the split around any notice, and a page of citing works.

Note: OpenCitations reads the references deposited openly with Crossref, DataCite, PubMed and others, so its count differs from Crossref's and misses works whose references are closed.`,
    inputSchema: z.object({
      doi: DoiSchema,
      period: z.enum(["all", "before", "after", "unclear"]).default("all").describe("For a work with a retraction or expression of concern: list the citing works published before it, after it, or too close to tell"),
      sort: z.enum(["newest", "oldest"]).default("newest").describe("By the citing work's publication date"),
      rows: z.number().int().min(1).max(CITING_MAX_ROWS).default(CITING_DEFAULT_ROWS).describe("Citing works per page"),
      offset: z.number().int().min(0).default(0).describe("Citing works to skip, for the next page"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/citing-works.html" } },
  }, async ({ doi: given, period, sort, rows, offset }) => {
    try {
      const doi = normalizeDoi(given);
      if (!doi) return toolError(new Error(`"${given}" is not a DOI, e.g. 10.1038/nature14539.`));
      const item = await fetchWork(doi);
      if (!item) return toolError(new Error(`Crossref has no record of the DOI ${doi}. crossref_doi_lookup says whether another agency registered it.`));
      const output = await citingWorks(item, { period, sort, rows, offset });
      return toolResult(citingText(output), output);
    } catch (error) {
      return toolError(error, `DOI ${given}`);
    }
  });
}
